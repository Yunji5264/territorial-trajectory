"use strict";

import * as d3 from "d3";
import { AnneauFrame, AnneauSlice } from "../models/anneauParser";

export class AnneauChart {
    private container: HTMLElement;
    private tooltip  : HTMLElement;

    constructor(container: HTMLElement) {
        this.container = container;
        d3.select(container)
            .append("svg")
            .attr("width", "100%")
            .attr("height", "100%");

        this.tooltip = document.createElement("div");
        this.tooltip.className = "anneau-tooltip";
        container.appendChild(this.tooltip);
    }

    showHint(message: string): void {
        const svg = d3.select(this.container).select<SVGSVGElement>("svg");
        svg.selectAll("*").remove();
        svg.append("text")
            .attr("x", "50%").attr("y", "50%")
            .attr("text-anchor", "middle")
            .attr("dominant-baseline", "middle")
            .attr("fill", "#888").attr("font-size", "14px")
            .text(message);
    }

    render(frame: AnneauFrame, measureName: string, duration = 50): void {
        const { slices, year } = frame;
        const total = slices.reduce((s, d) => s + d.value, 0);

        const rect    = this.container.getBoundingClientRect();
        const totalW  = rect.width  || 400;
        const totalH  = rect.height || 300;

        // Layout: ring on left, legend on right
        const legendW  = Math.max(100, Math.min(200, totalW * 0.30));
        const ringAreaW = totalW - legendW;
        const cx       = ringAreaW / 2;
        const cy       = totalH  / 2;
        const outerR   = Math.min(ringAreaW, totalH) / 2 * 0.82;
        const innerR   = outerR * 0.54;

        const svg = d3.select(this.container).select<SVGSVGElement>("svg");
        svg.attr("viewBox", `0 0 ${totalW} ${totalH}`);

        // ── Ring group ────────────────────────────────────────────────────
        let ring = svg.select<SVGGElement>("g.anneau-ring");
        if (ring.empty()) ring = svg.append("g").attr("class", "anneau-ring");
        ring.attr("transform", `translate(${cx},${cy})`);

        const pie = d3.pie<AnneauSlice>()
            .value(d => d.value)
            .sort(null)          // preserve category order
            .padAngle(0.005);

        const arcGen = d3.arc<d3.PieArcDatum<AnneauSlice>>()
            .innerRadius(innerR)
            .outerRadius(outerR)
            .cornerRadius(4);

        // Arc slightly larger for hover feel (same shape, just reference)
        const arcHover = d3.arc<d3.PieArcDatum<AnneauSlice>>()
            .innerRadius(innerR)
            .outerRadius(outerR + 6)
            .cornerRadius(4);

        const pieData = pie(slices);
        const tr = d3.transition().duration(duration).ease(d3.easeLinear);

        // ── Slices ────────────────────────────────────────────────────────
        const pathSel = ring.selectAll<SVGPathElement, d3.PieArcDatum<AnneauSlice>>("path.slice")
            .data(pieData, d => d.data.category);

        // Exit: fade out
        pathSel.exit()
            .transition(tr)
            .style("opacity", 0)
            .remove();

        // Capture closure refs for event handlers
        const tooltip = this.tooltip;
        const containerEl = this.container;

        const showTooltip = (event: MouseEvent, d: d3.PieArcDatum<AnneauSlice>) => {
            const pct = total > 0 ? (d.data.value / total * 100).toFixed(1) : "0.0";
            tooltip.textContent = "";
            const nameEl = document.createElement("div");
            nameEl.className = "tt-name";
            nameEl.textContent = d.data.category;
            const valueEl = document.createElement("div");
            valueEl.className = "tt-value";
            valueEl.textContent = fmtVal(d.data.value);
            const pctEl = document.createElement("div");
            pctEl.className = "tt-pct";
            pctEl.textContent = `${pct} %`;
            tooltip.appendChild(nameEl);
            tooltip.appendChild(valueEl);
            tooltip.appendChild(pctEl);
            tooltip.style.display = "block";
            positionTooltip(event, tooltip, containerEl);
        };

        const moveTooltip = (event: MouseEvent) => {
            positionTooltip(event, tooltip, containerEl);
        };

        const hideTooltip = () => {
            tooltip.style.display = "none";
        };

        // Enter: start collapsed (endAngle = startAngle) then expand
        pathSel.enter().append("path")
            .attr("class", "slice")
            .attr("fill", d => d.data.color)
            .attr("opacity", 0.88)
            .attr("stroke", "white")
            .attr("stroke-width", 1.5)
            .attr("d", d => arcGen({ ...d, endAngle: d.startAngle }) ?? "")
            .on("mouseenter", function(event: MouseEvent, d) {
                d3.select(this).raise()
                    .transition().duration(120)
                    .attr("d", arcHover(d) ?? "")
                    .attr("opacity", 1);
                showTooltip(event, d);
            })
            .on("mousemove", moveTooltip)
            .on("mouseleave", function(_, d) {
                d3.select(this)
                    .transition().duration(120)
                    .attr("d", arcGen(d) ?? "")
                    .attr("opacity", 0.88);
                hideTooltip();
            })
          .merge(pathSel)
            .attr("fill", d => d.data.color)
            .on("mouseenter", function(event: MouseEvent, d) {
                d3.select(this).raise()
                    .transition().duration(120)
                    .attr("d", arcHover(d) ?? "")
                    .attr("opacity", 1);
                showTooltip(event, d);
            })
            .on("mousemove", moveTooltip)
            .on("mouseleave", function(_, d) {
                d3.select(this)
                    .transition().duration(120)
                    .attr("d", arcGen(d) ?? "")
                    .attr("opacity", 0.88);
                hideTooltip();
            })
            .transition(tr)
            .attr("d", d => arcGen(d) ?? "");

        // ── Clean up any leftover center text from previous versions ──────
        ring.selectAll("text.ctr-measure, text.ctr-year, text.ctr-total").remove();
        // Also clean up any pct-labels that may have been left inside ring by older code
        ring.selectAll("text.pct-label").remove();

        // ── Percentage labels — separate SVG group always rendered above ring ──
        // By keeping labels in g.pct-layer (a sibling of g.anneau-ring appended
        // AFTER it), d3.select(path).raise() inside the ring group can never
        // push a path on top of these text elements.
        let pctLayer = svg.select<SVGGElement>("g.pct-layer");
        if (pctLayer.empty()) pctLayer = svg.append("g").attr("class", "pct-layer");
        pctLayer.attr("transform", `translate(${cx},${cy})`);

        const midR = (innerR + outerR) / 2;
        const labelArcGen = d3.arc<d3.PieArcDatum<AnneauSlice>>()
            .innerRadius(midR).outerRadius(midR);

        const labelFs = Math.max(9, Math.min(13, (outerR - innerR) * 0.38));

        const pctSel = pctLayer.selectAll<SVGTextElement, d3.PieArcDatum<AnneauSlice>>("text.pct-label")
            .data(pieData, d => d.data.category);

        pctSel.exit().remove();

        pctSel.enter().append("text")
            .attr("class", "pct-label")
            .attr("text-anchor", "middle")
            .attr("dominant-baseline", "middle")
            .attr("pointer-events", "none")
          .merge(pctSel)
            .transition(tr)
            .attr("transform", d => `translate(${labelArcGen.centroid(d)})`)
            .attr("font-size", d => {
                const pct = total > 0 ? d.data.value / total * 100 : 0;
                const span = d.endAngle - d.startAngle;
                return pct >= 3 && span >= 0.16 ? `${labelFs}px` : "0px";
            })
            .attr("font-weight", d => d.data.color === "#e8e8e8" ? "normal" : "bold")
            .attr("fill", d => d.data.color === "#e8e8e8" ? "#888" : "white")
            .text(d => {
                const pct = total > 0 ? d.data.value / total * 100 : 0;
                return pct >= 3 ? `${pct.toFixed(1)}%` : "";
            });

        // ── Legend ────────────────────────────────────────────────────────
        let legendG = svg.select<SVGGElement>("g.anneau-legend");
        if (legendG.empty()) legendG = svg.append("g").attr("class", "anneau-legend");
        legendG.attr("transform", `translate(${ringAreaW + 10}, 0)`);

        const itemH  = Math.max(13, Math.min(24, (totalH - 16) / Math.max(slices.length, 1)));
        const legH   = slices.length * itemH;
        const offsetY = Math.max(8, (totalH - legH) / 2);
        const dotSize = Math.min(10, itemH * 0.55);
        const legFs   = Math.max(9, Math.min(13, itemH * 0.62));
        const maxChars = Math.floor((legendW - dotSize - 10) / (legFs * 0.58));

        const legItems = legendG.selectAll<SVGGElement, AnneauSlice>("g.leg-item")
            .data(slices, d => d.category);

        legItems.exit().remove();

        const legEnter = legItems.enter().append("g").attr("class", "leg-item");
        legEnter.append("rect").attr("rx", 2).attr("ry", 2);
        legEnter.append("text").attr("dominant-baseline", "middle");

        const legMerged = legEnter.merge(legItems);

        legMerged.attr("transform", (_, i) => `translate(0, ${offsetY + i * itemH})`);

        legMerged.select("rect")
            .attr("width", dotSize).attr("height", dotSize)
            .attr("y", (itemH - dotSize) / 2)
            .attr("fill", d => d.color);

        legMerged.select<SVGTextElement>("text")
            .attr("x", dotSize + 6)
            .attr("y", itemH / 2)
            .attr("font-size", `${legFs}px`)
            .attr("fill", "#333")
            .text(d => d.category.length > maxChars
                ? d.category.slice(0, maxChars - 1) + "…"
                : d.category);
    }
}

function fmtVal(v: number): string {
    const abs = Math.abs(v);
    if (abs >= 1e9) return d3.format(".2s")(v);
    if (abs >= 1e6) return d3.format(".3s")(v);
    if (abs >= 1e3) return d3.format(",.0f")(v);
    return d3.format(".1f")(v);
}

function positionTooltip(event: MouseEvent, tooltip: HTMLElement, container: HTMLElement): void {
    const cRect = container.getBoundingClientRect();
    const tW    = tooltip.offsetWidth  || 120;
    const tH    = tooltip.offsetHeight || 60;
    const ox    = event.clientX - cRect.left;
    const oy    = event.clientY - cRect.top;
    const left  = ox + tW + 18 > cRect.width  ? ox - tW - 8 : ox + 12;
    const top   = oy + tH + 8  > cRect.height ? oy - tH - 8 : oy + 8;
    tooltip.style.left = `${left}px`;
    tooltip.style.top  = `${top}px`;
}
