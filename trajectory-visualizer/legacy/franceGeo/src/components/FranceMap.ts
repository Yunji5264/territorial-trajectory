"use strict";

import * as d3 from "d3";
import { regionsGeo, GeoFeature } from "../geo/geoData";
import { ParsedData, RegionDatum, normalize } from "../models/mapParser";

// ── Metropolitan France region codes (INSEE) ────────────────────────────────
const METRO_CODES = new Set(["11","24","27","28","32","44","52","53","75","76","84","93","94"]);
const METRO_FEATURES: GeoFeature[] = (regionsGeo.features as GeoFeature[]).filter(
    f => METRO_CODES.has(String((f as any).properties?.code))
);

const CTRL_H = 40;  // controls bar height in px

// ── Helpers ──────────────────────────────────────────────────────────────────
function formatValue(v: number): string {
    if (v >= 1_000_000) return (v / 1_000_000).toFixed(2) + " M";
    if (v >= 1_000)     return (v / 1_000).toFixed(1) + " k";
    return String(Math.round(v));
}

export class FranceMap {
    // ── DOM ──────────────────────────────────────────────────────────────────
    private container:   HTMLElement;
    private tooltip:     HTMLElement;
    private ctrlNormal:  HTMLDivElement;
    private ctrlSelMode: HTMLDivElement;
    private selCountEl:  HTMLSpanElement;
    private clearBtn:    HTMLButtonElement;

    // ── D3 ───────────────────────────────────────────────────────────────────
    private svg:     d3.Selection<SVGSVGElement,  unknown, null, undefined>;
    private defs:    d3.Selection<SVGDefsElement, unknown, null, undefined>;
    private mapG:    d3.Selection<SVGGElement,    unknown, null, undefined>;
    private legendG: d3.Selection<SVGGElement,    unknown, null, undefined>;

    // ── Callbacks ────────────────────────────────────────────────────────────
    private onSelect:   (codes: string[]) => void;
    private onDeselect: () => void;

    // ── Per-render state ─────────────────────────────────────────────────────
    private nameMap      = new Map<string, RegionDatum>();
    private codeMap      = new Map<string, RegionDatum>();
    private fillCache    = new Map<string, string>();
    private hasIndicator = false;
    private totalSum     = 0;

    // ── Selection / highlight state ──────────────────────────────────────────
    //   activeSet : regions currently highlighted (single click OR confirmed multi)
    //   selMode   : true while the multi-select panel is open
    //   selSet    : temp set used while building a multi-selection
    //   prevActive: snapshot of activeSet taken at enterSelMode (for cancel)
    private activeSet  = new Set<string>();
    private selMode    = false;
    private selSet     = new Set<string>();
    private prevActive = new Set<string>();

    // ────────────────────────────────────────────────────────────────────────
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

        // Normal mode panel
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

        // Selection mode panel
        this.ctrlSelMode = document.createElement("div");
        this.ctrlSelMode.className     = "ctrl-selmode";
        this.ctrlSelMode.style.display = "none";
        ctrlBar.appendChild(this.ctrlSelMode);

        this.selCountEl = document.createElement("span");
        this.selCountEl.className   = "sel-count";
        this.selCountEl.textContent = "0 région(s) sélectionnée(s)";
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
        this.legendG = this.svg.append<SVGGElement>("g").attr("class", "map-legend");

        // Click on SVG background → clear highlight
        this.svg.on("click", (ev: MouseEvent) => {
            if (ev.target === this.svg.node()) this.clearActive();
        });

        // ── Tooltip ───────────────────────────────────────────────────────────
        this.tooltip = document.createElement("div");
        this.tooltip.className = "map-tooltip";
        container.appendChild(this.tooltip);
    }

    // ── Public ───────────────────────────────────────────────────────────────

    render(parsed: ParsedData, width: number, height: number): void {
        const mapH = Math.max(1, height - CTRL_H);
        this.svg.attr("viewBox", `0 0 ${width} ${mapH}`);

        const { data, totalSum, maxValue, hasIndicator } = parsed;
        this.totalSum     = totalSum;
        this.hasIndicator = hasIndicator;

        this.nameMap = new Map(data.filter(d => d.geoName).map(d => [normalize(d.geoName), d]));
        this.codeMap = new Map(data.filter(d => d.geoCode).map(d => [d.geoCode, d]));

        const colorScale = d3.scaleSequential(d3.interpolateBlues)
            .domain([0, maxValue || 1]);

        const getFill = (f: GeoFeature): string => {
            if (!hasIndicator) return "#4e79a7";
            const d = this.lookupDatum(f);
            return d ? colorScale(d.value) : "#eee";
        };

        // Refresh fill cache (used by updateHighlightVisuals)
        this.fillCache.clear();
        for (const f of METRO_FEATURES) {
            this.fillCache.set(String(f.properties.code), getFill(f));
        }

        // ── Manual Mercator via geoTransform (no spherical clipping) ──────────
        const mercY = (lat: number): number =>
            Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360));

        const lonSpan = (9.56 - (-5.15)) * Math.PI / 180;
        const ySpan   = mercY(51.09) - mercY(41.33);

        const PAD = 20, LEG = 50;
        const mapW = width  - 2 * PAD - LEG;
        const sc   = Math.min(mapW / lonSpan, (mapH - 2 * PAD) / ySpan);

        const cLon  = ((-5.15 + 9.56) / 2) * Math.PI / 180;
        const cMerc = (mercY(41.33) + mercY(51.09)) / 2;
        const tx    = PAD + mapW / 2 - sc * cLon;
        const ty    = mapH / 2       + sc * cMerc;

        const customProj = d3.geoTransform({
            point(lon: number, lat: number) {
                const px = sc * (lon * Math.PI / 180) + tx;
                const py = -sc * mercY(lat) + ty;
                (this as any).stream.point(px, py);
            }
        });
        const pathGen = d3.geoPath(customProj);

        // ── D3 join ───────────────────────────────────────────────────────────
        const sel = this.mapG
            .selectAll<SVGPathElement, GeoFeature>("path.region")
            .data(METRO_FEATURES, (f: GeoFeature) => String(f.properties.code));

        const entered = sel.enter().append("path").attr("class", "region");
        const merged  = sel.merge(entered);

        merged.attr("d", (f: GeoFeature) => pathGen(f as any) ?? "");

        // Events re-attached every render so closures use latest data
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

        // ── Visual state at end of render ──────────────────────────────────────
        if (this.selMode) {
            this.updateSelModeVisuals();
        } else if (this.activeSet.size > 0) {
            this.updateHighlightVisuals();
        } else {
            merged.transition().duration(600).ease(d3.easeCubicOut)
                .attr("fill",         getFill)
                .attr("stroke",       "#fff")
                .attr("stroke-width", "0.8");
        }

        this.renderLegend(hasIndicator, maxValue, colorScale, width, mapH);
    }

    // ── Single-click (normal mode) ────────────────────────────────────────────

    private handleSingleClick(code: string): void {
        if (this.activeSet.has(code) && this.activeSet.size === 1) {
            // Toggle off: deselect
            this.clearActive();
        } else {
            // Select this region (replace any previous selection)
            this.activeSet.clear();
            this.activeSet.add(code);
            this.clearBtn.style.display = "inline-block";
            this.updateHighlightVisuals();
            this.onSelect([code]);
        }
    }

    // ── Highlight visuals (activeSet) ─────────────────────────────────────────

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
                    ? "#1a3d5e" : "#fff"
            )
            .attr("stroke-width", (f: GeoFeature) =>
                hasActive && this.activeSet.has(String(f.properties.code))
                    ? "2.5" : "0.8"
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

    // ── Multi-selection mode ──────────────────────────────────────────────────

    private enterSelMode(): void {
        this.prevActive = new Set(this.activeSet);  // snapshot for cancel
        this.selMode = true;
        this.selSet.clear();
        // Pre-populate selSet from current activeSet
        this.activeSet.forEach(c => this.selSet.add(c));
        this.ctrlNormal.style.display  = "none";
        this.ctrlSelMode.style.display = "flex";
        this.updateSelModeVisuals();
    }

    private cancelSel(): void {
        // Restore state from before entering selection mode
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
        this.selCountEl.textContent = `${this.selSet.size} région(s) sélectionnée(s)`;
        this.mapG.selectAll<SVGPathElement, GeoFeature>("path.region")
            .attr("fill", (f: GeoFeature) =>
                this.selSet.has(String(f.properties.code)) ? "#4e79a7" : "#d0d0d0"
            )
            .attr("stroke", (f: GeoFeature) =>
                this.selSet.has(String(f.properties.code)) ? "#1a3d5e" : "#fff"
            )
            .attr("stroke-width", (f: GeoFeature) =>
                this.selSet.has(String(f.properties.code)) ? "2.5" : "0.8"
            );
    }

    // ── Lookup ───────────────────────────────────────────────────────────────

    private lookupDatum(f: GeoFeature): RegionDatum | undefined {
        return this.nameMap.get(normalize(String(f.properties.nom)))
            ?? this.codeMap.get(String(f.properties.code));
    }

    // ── Legend ────────────────────────────────────────────────────────────────

    private renderLegend(
        show: boolean, maxValue: number,
        colorScale: d3.ScaleSequential<string, never>,
        width: number, mapH: number
    ): void {
        this.legendG.selectAll("*").remove();
        if (!show || maxValue === 0) return;

        const BAR_W = 12, BAR_H = 120;
        this.legendG.attr("transform", `translate(${width - 42},${(mapH - BAR_H) / 2})`);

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
        lbl(0,     formatValue(maxValue));
        lbl(BAR_H, "0");
    }

    // ── Tooltip ───────────────────────────────────────────────────────────────

    private showTooltip(ev: MouseEvent, feat: GeoFeature): void {
        this.tooltip.textContent = "";
        const code  = this.lookupDatum(feat)?.geoCode || String(feat.properties.code);
        const datum = this.lookupDatum(feat);

        const nameEl = document.createElement("div");
        nameEl.className = "tt-name";
        nameEl.textContent = String(feat.properties.nom);
        this.tooltip.appendChild(nameEl);

        if (this.selMode) {
            const stEl = document.createElement("div");
            stEl.className   = "tt-value";
            stEl.textContent = this.selSet.has(code)
                ? "✓ Sélectionnée"
                : "Cliquer pour sélectionner";
            this.tooltip.appendChild(stEl);
        } else if (this.hasIndicator) {
            const valEl = document.createElement("div");
            valEl.className   = "tt-value";
            valEl.textContent = datum ? formatValue(datum.value) : "—";
            this.tooltip.appendChild(valEl);

            if (datum && this.totalSum > 0) {
                const pctEl = document.createElement("div");
                pctEl.className   = "tt-pct";
                pctEl.textContent = (datum.value / this.totalSum * 100).toFixed(1) + " %";
                this.tooltip.appendChild(pctEl);
            }
        }

        this.tooltip.style.display = "block";
        this.positionTooltip(ev);
    }

    private moveTooltip(ev: MouseEvent): void { this.positionTooltip(ev); }
    private hideTooltip(): void { this.tooltip.style.display = "none"; }

    private positionTooltip(ev: MouseEvent): void {
        const rect = this.container.getBoundingClientRect();
        const tW   = this.tooltip.offsetWidth  || 140;
        const tH   = this.tooltip.offsetHeight || 56;
        const ox   = ev.clientX - rect.left;
        const oy   = ev.clientY - rect.top;
        const left = ox + tW + 18 > rect.width  ? ox - tW - 8 : ox + 12;
        const top  = oy + tH + 8  > rect.height ? oy - tH - 8 : oy + 8;
        this.tooltip.style.left = `${left}px`;
        this.tooltip.style.top  = `${top}px`;
    }
}
