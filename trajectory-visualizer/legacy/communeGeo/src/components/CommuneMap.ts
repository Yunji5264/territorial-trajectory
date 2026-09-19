"use strict";

import * as d3 from "d3";
import { communeGeo, GeoFeature } from "../geo/geoData";
import { ParsedData, RegionDatum, normalize } from "../models/mapParser";

const CTRL_H = 40;

// ── Bulles (indicateur 2) ─────────────────────────────────────────────────────
const BUBBLE_FILL   = "#f1c40f"; // jaune
const BUBBLE_STROKE = "#a67c00"; // jaune foncé (aussi le haut de l'échelle ci-dessous)
const bubbleInterpolator = d3.interpolateRgb("#fdf3c4", BUBBLE_STROKE);

function formatValue(v: number, isPercentage = false): string {
    if (isPercentage) return (v * 100).toFixed(1) + " %";
    if (v >= 1_000_000) return (v / 1_000_000).toFixed(2) + " M";
    if (v >= 1_000)     return (v / 1_000).toFixed(1) + " k";
    return String(Math.round(v));
}

// Couleur "à la valeur" d'un indicateur, dans la même famille que sa
// représentation sur la carte : plus la valeur est proche du max, plus la
// teinte est foncée. Un plancher (t=0.35) garde le texte lisible même à 0.
function shade(interp: (t: number) => string, value: number, max: number): string {
    if (max <= 0) return interp(0.7);
    const t = 0.35 + 0.65 * Math.max(0, Math.min(1, value / max));
    return interp(t);
}

export class CommuneMap {
    // ── DOM ──────────────────────────────────────────────────────────────────
    private container:   HTMLElement;
    private tooltip:     HTMLElement;
    private statsBox:    HTMLDivElement;
    private ctrlNormal:  HTMLDivElement;
    private ctrlSelMode: HTMLDivElement;
    private selCountEl:  HTMLSpanElement;
    private clearBtn:    HTMLButtonElement;

    // ── D3 ───────────────────────────────────────────────────────────────────
    private svg:     d3.Selection<SVGSVGElement,  unknown, null, undefined>;
    private defs:    d3.Selection<SVGDefsElement, unknown, null, undefined>;
    private mapG:    d3.Selection<SVGGElement,    unknown, null, undefined>;
    private bubbleG: d3.Selection<SVGGElement,    unknown, null, undefined>;
    private legendG: d3.Selection<SVGGElement,    unknown, null, undefined>;

    // ── Callbacks ────────────────────────────────────────────────────────────
    private onSelect:   (codes: string[]) => void;
    private onDeselect: () => void;

    // ── Per-render state ─────────────────────────────────────────────────────
    private nameMap       = new Map<string, RegionDatum>();
    private codeMap       = new Map<string, RegionDatum>();
    private fillCache     = new Map<string, string>();
    private centroidCache = new Map<string, [number, number]>();
    private hasIndicator  = false;
    private hasIndicator2 = false;
    private measureName   = "Indicateur";
    private measureName2  = "Indicateur 2";
    private isPercentage  = false;
    private isPercentage2 = false;

    // ── Selection state ──────────────────────────────────────────────────────
    private activeSet  = new Set<string>();
    private selMode    = false;
    private selSet     = new Set<string>();
    private prevActive = new Set<string>();

    // ── Zoom ─────────────────────────────────────────────────────────────────
    private zoom!: d3.ZoomBehavior<SVGSVGElement, unknown>;
    private zoomMoved = false;

    constructor(
        container:  HTMLElement,
        onSelect:   (codes: string[]) => void,
        onDeselect: () => void
    ) {
        this.container  = container;
        this.onSelect   = onSelect;
        this.onDeselect = onDeselect;

        // ── Controls bar ─────────────────────────────────────────────────────
        const ctrlBar = document.createElement("div");
        ctrlBar.className = "map-ctrl";
        container.appendChild(ctrlBar);

        this.ctrlNormal = document.createElement("div");
        this.ctrlNormal.className = "ctrl-normal";
        ctrlBar.appendChild(this.ctrlNormal);

        const selEnterBtn = document.createElement("button");
        selEnterBtn.className   = "btn-sel-enter";
        selEnterBtn.textContent = "☑ Sélection multiple";
        selEnterBtn.addEventListener("click", () => this.enterSelMode());
        this.ctrlNormal.appendChild(selEnterBtn);

        this.clearBtn = document.createElement("button");
        this.clearBtn.className    = "btn-clear";
        this.clearBtn.textContent  = "✕ Effacer";
        this.clearBtn.style.display = "none";
        this.clearBtn.addEventListener("click", () => this.clearActive());
        this.ctrlNormal.appendChild(this.clearBtn);

        const zoomResetBtn = document.createElement("button");
        zoomResetBtn.className   = "btn-zoom-reset";
        zoomResetBtn.textContent = "↺";
        zoomResetBtn.title       = "Réinitialiser le zoom (double-clic)";
        zoomResetBtn.addEventListener("click", () => this.resetZoom());
        this.ctrlNormal.appendChild(zoomResetBtn);

        this.ctrlSelMode = document.createElement("div");
        this.ctrlSelMode.className     = "ctrl-selmode";
        this.ctrlSelMode.style.display = "none";
        ctrlBar.appendChild(this.ctrlSelMode);

        this.selCountEl = document.createElement("span");
        this.selCountEl.className   = "sel-count";
        this.selCountEl.textContent = "0 commune(s) sélectionnée(s)";
        this.ctrlSelMode.appendChild(this.selCountEl);

        const confirmBtn = document.createElement("button");
        confirmBtn.className   = "btn-confirm";
        confirmBtn.textContent = "✓ Valider";
        confirmBtn.addEventListener("click", () => this.confirmSel());
        this.ctrlSelMode.appendChild(confirmBtn);

        const cancelBtn = document.createElement("button");
        cancelBtn.className   = "btn-cancel";
        cancelBtn.textContent = "✗ Annuler";
        cancelBtn.addEventListener("click", () => this.cancelSel());
        this.ctrlSelMode.appendChild(cancelBtn);

        // ── SVG ───────────────────────────────────────────────────────────────
        this.svg = d3.select(container).append<SVGSVGElement>("svg")
            .style("position", "absolute")
            .style("top",    `${CTRL_H}px`)
            .style("left",   "0")
            .style("width",  "100%")
            .style("height", `calc(100% - ${CTRL_H}px)`);

        this.defs    = this.svg.append("defs");
        this.mapG    = this.svg.append<SVGGElement>("g").attr("class", "map-layer");
        this.bubbleG = this.mapG.append<SVGGElement>("g").attr("class", "map-bubbles");
        this.legendG = this.svg.append<SVGGElement>("g").attr("class", "map-legend");

        // ── Zoom behaviour ────────────────────────────────────────────────────
        this.zoom = d3.zoom<SVGSVGElement, unknown>()
            .scaleExtent([0.5, 12])
            .on("zoom", (ev: d3.D3ZoomEvent<SVGSVGElement, unknown>) => {
                this.mapG.attr("transform", ev.transform.toString());
                if (ev.sourceEvent?.type === "mousemove") this.zoomMoved = true;
            })
            .on("end", () => {
                // Reset after the click event (which fires synchronously after mouseup) is handled
                setTimeout(() => { this.zoomMoved = false; }, 0);
            });
        this.svg.call(this.zoom);
        // Replace D3's default double-click zoom-in with zoom reset
        this.svg.on("dblclick.zoom", null);

        this.svg.on("click", (ev: MouseEvent) => {
            if (this.zoomMoved) return;
            if (ev.target === this.svg.node()) this.clearActive();
        });

        // ── Tooltip ───────────────────────────────────────────────────────────
        this.tooltip = document.createElement("div");
        this.tooltip.className = "map-tooltip";
        container.appendChild(this.tooltip);

        // ── Stats box (min/max par indicateur) ──────────────────────────────────
        this.statsBox = document.createElement("div");
        this.statsBox.className = "map-stats";
        container.appendChild(this.statsBox);
    }

    render(parsed: ParsedData, width: number, height: number): void {
        const mapH = Math.max(1, height - CTRL_H);
        this.svg.attr("viewBox", `0 0 ${width} ${mapH}`);

        const {
            data,
            maxValue, maxLocation, minValue, minLocation, hasIndicator, measureName, isPercentage,
            maxValue2, maxLocation2, minValue2, minLocation2, hasIndicator2, measureName2, isPercentage2,
        } = parsed;
        this.hasIndicator  = hasIndicator;
        this.hasIndicator2 = hasIndicator2;
        this.measureName   = measureName;
        this.measureName2  = measureName2;
        this.isPercentage  = isPercentage;
        this.isPercentage2 = isPercentage2;

        this.nameMap = new Map(data.filter(d => d.geoName).map(d => [normalize(d.geoName), d]));
        this.codeMap = new Map(data.filter(d => d.geoCode).map(d => [d.geoCode, d]));

        const colorScale = d3.scaleSequential(d3.interpolateBlues)
            .domain([0, maxValue || 1]);

        const getFill = (f: GeoFeature): string => {
            if (!hasIndicator) return "#4e79a7";
            const d = this.lookupDatum(f);
            return d ? colorScale(d.value) : "#eee";
        };

        this.fillCache.clear();
        for (const f of communeGeo.features) {
            this.fillCache.set(String(f.properties.code), getFill(f));
        }

        // Auto-fit projection to the communes bounding box
        const PAD = 10, LEG = 50;
        const projection = d3.geoMercator()
            .fitExtent([[PAD, PAD], [width - PAD - LEG, mapH - PAD]], communeGeo as any);
        const pathGen = d3.geoPath(projection);

        this.centroidCache.clear();
        for (const f of communeGeo.features) {
            this.centroidCache.set(String(f.properties.code), pathGen.centroid(f as any));
        }

        // ── D3 join ───────────────────────────────────────────────────────────
        const sel = this.mapG
            .selectAll<SVGPathElement, GeoFeature>("path.region")
            .data(communeGeo.features, (f: GeoFeature) => String(f.properties.code));

        const entered = sel.enter().append("path").attr("class", "region");
        const merged  = sel.merge(entered);

        merged.attr("d", (f: GeoFeature) => pathGen(f as any) ?? "");

        merged
            .style("cursor", "pointer")
            .on("mouseenter", (ev: MouseEvent, f: GeoFeature) => {
                d3.select(ev.currentTarget as SVGPathElement).style("opacity", "0.8");
                this.showTooltip(ev, f);
            })
            .on("mousemove",  (ev: MouseEvent) => this.moveTooltip(ev))
            .on("mouseleave", (ev: MouseEvent) => {
                d3.select(ev.currentTarget as SVGPathElement).style("opacity", "1");
                this.hideTooltip();
            })
            .on("click", (_ev: MouseEvent, f: GeoFeature) => {
                const code = this.lookupDatum(f)?.geoCode || String(f.properties.code);
                if (!code) return;
                if (this.selMode) {
                    this.toggleInSelSet(code);
                } else {
                    this.handleSingleClick(code);
                }
            });

        sel.exit().remove();

        if (this.selMode) {
            this.updateSelModeVisuals();
        } else if (this.activeSet.size > 0) {
            this.updateHighlightVisuals();
        } else {
            merged.transition().duration(600).ease(d3.easeCubicOut)
                .attr("fill",         getFill)
                .attr("stroke",       "#999")
                .attr("stroke-width", "0.5");
        }

        // ── Bulles (second indicateur) ──────────────────────────────────────────
        this.bubbleG.raise();

        const MAX_R = 20;
        const radiusScale = d3.scaleSqrt()
            .domain([0, maxValue2 || 1])
            .range([0, MAX_R]);

        const bubbleData = hasIndicator2 ? communeGeo.features : [];
        const bubbleSel = this.bubbleG
            .selectAll<SVGCircleElement, GeoFeature>("circle.bubble")
            .data(bubbleData, (f: GeoFeature) => String(f.properties.code));

        const bubbleEntered = bubbleSel.enter().append("circle")
            .attr("class", "bubble")
            .attr("pointer-events", "none")
            .attr("fill",           BUBBLE_FILL)
            .attr("fill-opacity",   "0.65")
            .attr("stroke",         BUBBLE_STROKE)
            .attr("stroke-width",   "1")
            .attr("r", 0);

        bubbleSel.merge(bubbleEntered)
            .attr("cx", (f: GeoFeature) => this.centroidCache.get(String(f.properties.code))?.[0] ?? 0)
            .attr("cy", (f: GeoFeature) => this.centroidCache.get(String(f.properties.code))?.[1] ?? 0)
            .transition().duration(600).ease(d3.easeCubicOut)
            .attr("r", (f: GeoFeature) => {
                const d = this.lookupDatum(f);
                return d ? radiusScale(Math.max(0, d.value2)) : 0;
            });

        bubbleSel.exit().remove();

        this.renderLegend(hasIndicator, maxValue, colorScale, width, mapH);

        this.renderStatsBox({
            hasIndicator, measureName, maxValue, maxLocation, minValue, minLocation, isPercentage,
            maxColor:  shade(d3.interpolateBlues, maxValue, maxValue),
            minColor:  shade(d3.interpolateBlues, minValue, maxValue),
            hasIndicator2, measureName2, maxValue2, maxLocation2, minValue2, minLocation2, isPercentage2,
            maxColor2: shade(bubbleInterpolator, maxValue2, maxValue2),
            minColor2: shade(bubbleInterpolator, minValue2, maxValue2),
        });
    }

    private handleSingleClick(code: string): void {
        if (this.activeSet.has(code) && this.activeSet.size === 1) {
            this.clearActive();
        } else {
            this.activeSet.clear();
            this.activeSet.add(code);
            this.clearBtn.style.display = "inline-block";
            this.updateHighlightVisuals();
            this.onSelect([code]);
        }
    }

    private updateHighlightVisuals(): void {
        const hasActive = this.activeSet.size > 0;
        this.mapG.selectAll<SVGPathElement, GeoFeature>("path.region")
            .attr("fill", (f: GeoFeature) => {
                const code = String(f.properties.code);
                if (!hasActive) return this.fillCache.get(code) ?? "#eee";
                return this.activeSet.has(code)
                    ? (this.fillCache.get(code) ?? "#4e79a7")
                    : "#d0d0d0";
            })
            .attr("stroke", (f: GeoFeature) =>
                hasActive && this.activeSet.has(String(f.properties.code))
                    ? "#1a3d5e" : "#999"
            )
            .attr("stroke-width", (f: GeoFeature) =>
                hasActive && this.activeSet.has(String(f.properties.code))
                    ? "1.5" : "0.5"
            );
    }

    // Independent host adapter: synchronize selection without emitting another event.
    public setSelection(codes: string[]): void {
        this.activeSet = new Set(codes);
        this.clearBtn.style.display = codes.length ? "inline-block" : "none";
        this.updateHighlightVisuals();
    }

    private clearActive(): void {
        this.activeSet.clear();
        this.clearBtn.style.display = "none";
        this.updateHighlightVisuals();
        this.onDeselect();
    }

    private enterSelMode(): void {
        this.prevActive = new Set(this.activeSet);
        this.selMode = true;
        this.selSet.clear();
        this.activeSet.forEach(c => this.selSet.add(c));
        this.ctrlNormal.style.display  = "none";
        this.ctrlSelMode.style.display = "flex";
        this.updateSelModeVisuals();
    }

    private cancelSel(): void {
        this.selMode = false;
        this.selSet.clear();
        this.activeSet = new Set(this.prevActive);
        this.ctrlNormal.style.display  = "";
        this.ctrlSelMode.style.display = "none";
        this.clearBtn.style.display    = this.activeSet.size > 0 ? "inline-block" : "none";
        this.updateHighlightVisuals();
    }

    private confirmSel(): void {
        const codes = Array.from(this.selSet);
        this.selMode = false;
        this.selSet.clear();
        this.ctrlNormal.style.display  = "";
        this.ctrlSelMode.style.display = "none";

        if (codes.length > 0) {
            this.activeSet = new Set(codes);
            this.clearBtn.style.display = "inline-block";
            this.updateHighlightVisuals();
            this.onSelect(codes);
        } else {
            this.clearActive();
        }
    }

    private toggleInSelSet(code: string): void {
        if (this.selSet.has(code)) this.selSet.delete(code);
        else                        this.selSet.add(code);
        this.updateSelModeVisuals();
    }

    private updateSelModeVisuals(): void {
        this.selCountEl.textContent = `${this.selSet.size} commune(s) sélectionnée(s)`;
        this.mapG.selectAll<SVGPathElement, GeoFeature>("path.region")
            .attr("fill", (f: GeoFeature) =>
                this.fillCache.get(String(f.properties.code)) ?? "#eee"
            )
            .attr("stroke", (f: GeoFeature) =>
                this.selSet.has(String(f.properties.code)) ? "#1a3d5e" : "#999"
            )
            .attr("stroke-width", (f: GeoFeature) =>
                this.selSet.has(String(f.properties.code)) ? "2" : "0.5"
            );
    }

    private resetZoom(): void {
        this.svg.transition().duration(400)
            .call(this.zoom.transform, d3.zoomIdentity);
    }

    private lookupDatum(f: GeoFeature): RegionDatum | undefined {
        return this.nameMap.get(normalize(String(f.properties.nom)))
            ?? this.codeMap.get(String(f.properties.code));
    }

    private renderLegend(
        show: boolean, maxValue: number,
        colorScale: d3.ScaleSequential<string, never>,
        width: number, mapH: number
    ): void {
        this.legendG.selectAll("*").remove();
        if (!show || maxValue === 0) return;

        // S'adapte à la taille du visuel : la barre grandit/rétrécit avec la
        // zone de carte disponible, avec des bornes pour rester lisible.
        const BAR_W = Math.max(8, Math.min(16, width * 0.02));
        const BAR_H = Math.max(50, Math.min(200, mapH * 0.5));
        const LABEL_SPACE = 34; // place réservée pour le texte de valeur à droite de la barre
        this.legendG.attr("transform", `translate(${width - BAR_W - LABEL_SPACE},${(mapH - BAR_H) / 2})`);

        const gradId = "map-leg-grad";
        this.defs.select(`#${gradId}`).remove();
        const grad = this.defs.append("linearGradient")
            .attr("id", gradId)
            .attr("x1", "0").attr("x2", "0")
            .attr("y1", "1").attr("y2", "0");
        for (let i = 0; i <= 10; i++) {
            grad.append("stop")
                .attr("offset", `${i * 10}%`)
                .attr("stop-color", colorScale(maxValue * i / 10));
        }

        this.legendG.append("rect")
            .attr("width", BAR_W).attr("height", BAR_H)
            .attr("rx", 2).attr("fill", `url(#${gradId})`);

        const lbl = (y: number, txt: string) =>
            this.legendG.append("text")
                .attr("x", BAR_W + 4).attr("y", y)
                .attr("font-size", "10").attr("dominant-baseline", "middle")
                .attr("fill", "#555").attr("font-family", "sans-serif")
                .text(txt);
        lbl(0,     formatValue(maxValue, this.isPercentage));
        lbl(BAR_H, formatValue(0, this.isPercentage));
    }

    private renderStatsBox(s: {
        hasIndicator: boolean; measureName: string; isPercentage: boolean;
        maxValue: number; maxLocation: string; minValue: number; minLocation: string;
        maxColor: string; minColor: string;
        hasIndicator2: boolean; measureName2: string; isPercentage2: boolean;
        maxValue2: number; maxLocation2: string; minValue2: number; minLocation2: string;
        maxColor2: string; minColor2: string;
    }): void {
        this.statsBox.textContent = "";

        const block = (
            name: string, isPct: boolean,
            maxV: number, maxLoc: string, maxColor: string,
            minV: number, minLoc: string, minColor: string
        ) => {
            const wrap = document.createElement("div");
            wrap.className = "stats-block";

            const title = document.createElement("div");
            title.className   = "stats-title";
            title.textContent = name;
            wrap.appendChild(title);

            const maxEl = document.createElement("div");
            maxEl.className         = "stats-line stats-max";
            maxEl.textContent       = `▲ Max : ${maxLoc} (${formatValue(maxV, isPct)})`;
            maxEl.style.color       = maxColor;
            wrap.appendChild(maxEl);

            const minEl = document.createElement("div");
            minEl.className         = "stats-line stats-min";
            minEl.textContent       = `▼ Min : ${minLoc} (${formatValue(minV, isPct)})`;
            minEl.style.color       = minColor;
            wrap.appendChild(minEl);

            return wrap;
        };

        if (s.hasIndicator) {
            this.statsBox.appendChild(block(
                s.measureName, s.isPercentage,
                s.maxValue, s.maxLocation, s.maxColor,
                s.minValue, s.minLocation, s.minColor
            ));
        }
        if (s.hasIndicator2) {
            this.statsBox.appendChild(block(
                s.measureName2, s.isPercentage2,
                s.maxValue2, s.maxLocation2, s.maxColor2,
                s.minValue2, s.minLocation2, s.minColor2
            ));
        }

        this.statsBox.style.display = (s.hasIndicator || s.hasIndicator2) ? "block" : "none";
    }

    private showTooltip(ev: MouseEvent, feat: GeoFeature): void {
        this.tooltip.textContent = "";
        const code  = this.lookupDatum(feat)?.geoCode || String(feat.properties.code);
        const datum = this.lookupDatum(feat);

        const nameEl = document.createElement("div");
        nameEl.className   = "tt-name";
        nameEl.textContent = String(feat.properties.nom);
        this.tooltip.appendChild(nameEl);

        const codeEl = document.createElement("div");
        codeEl.className   = "tt-pct";
        codeEl.textContent = code;
        this.tooltip.appendChild(codeEl);

        if (this.selMode) {
            const stEl = document.createElement("div");
            stEl.className   = "tt-value";
            stEl.textContent = this.selSet.has(code) ? "✓ Sélectionnée" : "Cliquer pour sélectionner";
            this.tooltip.appendChild(stEl);
        } else {
            if (this.hasIndicator) {
                const valEl = document.createElement("div");
                valEl.className   = "tt-value";
                valEl.textContent = `${this.measureName} : ${datum ? formatValue(datum.value, this.isPercentage) : "—"}`;
                this.tooltip.appendChild(valEl);
            }

            if (this.hasIndicator2) {
                const val2El = document.createElement("div");
                val2El.className   = "tt-pct";
                val2El.textContent = `${this.measureName2} : ${datum ? formatValue(datum.value2, this.isPercentage2) : "—"}`;
                this.tooltip.appendChild(val2El);
            }
        }

        this.tooltip.style.display = "block";
        this.positionTooltip(ev);
    }

    private moveTooltip(ev: MouseEvent): void { this.positionTooltip(ev); }
    private hideTooltip(): void { this.tooltip.style.display = "none"; }

    private positionTooltip(ev: MouseEvent): void {
        const rect = this.container.getBoundingClientRect();
        const tW   = this.tooltip.offsetWidth  || 160;
        const tH   = this.tooltip.offsetHeight || 64;
        const ox   = ev.clientX - rect.left;
        const oy   = ev.clientY - rect.top;
        const left = ox + tW + 18 > rect.width  ? ox - tW - 8 : ox + 12;
        const top  = oy + tH + 8  > rect.height ? oy - tH - 8 : oy + 8;
        this.tooltip.style.left = `${left}px`;
        this.tooltip.style.top  = `${top}px`;
    }
}
