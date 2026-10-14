"use strict";

import * as d3 from "d3";
import { endTicks } from "../../../../lib/axis.mjs";
import { dualBarLayout, dualBarRow, measureChartContainer, measureSvgLabelWidth } from "../../../../lib/bar-layout.mjs";
import { DualFrame, DualBarData } from "../models/dualBarParser";

/** Fixed color for each indicator — independent of category */
const COLOR1 = "#9467bd";
const COLOR2 = "#17becf";

// 未被高亮时的透明度
const DIM_OPACITY = 0.2;

export class DualBarChart {
    private container: HTMLElement;
    private outPanel: HTMLDivElement;
    private highlightedCategories: Set<string> | null = null;
    private sortBy: "v1" | "v2" = "v1";

    setSortBy(key: "v1" | "v2"): void { this.sortBy = key; }

    constructor(container: HTMLElement) {
        this.container = container;
        d3.select(container)
            .append("svg")
            .attr("width", "100%")
            .attr("height", "100%");

        this.outPanel = document.createElement("div");
        this.outPanel.className = "rb-out-panel";
        this.outPanel.style.display = "none";
        container.appendChild(this.outPanel);
    }

    // visual.ts 在每次 update() 时调用
    setHighlight(categories: Set<string> | null): void {
        this.highlightedCategories = categories;
    }

    showHint(message: string): void {
        const svg = d3.select(this.container).select<SVGSVGElement>("svg");
        svg.selectAll("*").remove();
        svg.append("text")
            .attr("class", "rb-hint")
            .attr("x", "50%").attr("y", "50%")
            .attr("text-anchor", "middle")
            .attr("dominant-baseline", "middle")
            .attr("fill", "#888").attr("font-size", "14px")
            .text(message);
    }

    render(
        frame: DualFrame,
        measure1Name: string,
        measure2Name: string,
        max1: number,
        max2: number,
        duration = 50
    ): void {
        const finite = (value: number | null): value is number => Number.isFinite(value);
        const requested = this.sortBy === "v1" ? "value1" : "value2";
        const fallback = requested === "value1" ? "value2" : "value1";
        const sortKey = frame.bars.some(bar => finite(bar[requested])) ? requested : fallback;
        const bars = [...frame.bars].sort((a, b) =>
            (finite(b[sortKey]) ? b[sortKey] : -Infinity) - (finite(a[sortKey]) ? a[sortKey] : -Infinity)
        );
        const { width: totalW, height: totalH } = measureChartContainer(this.container, { fallbackWidth: 400, fallbackHeight: 300 });
        const svg = d3.select(this.container).select<SVGSVGElement>("svg");
        const labelWidth = measureSvgLabelWidth(svg.node(), bars.map(bar => bar.category), "cat-label");
        const layout = dualBarLayout(totalW, totalH, bars.length, labelWidth);
        const { margin, plotWidth: W, plotHeight: H, rowStep: rowH, subHeight: subH } = layout;
        this.container.dataset.renderer = "dual-bars";
        this.container.dataset.plotHeight = String(Math.round(H));
        this.container.dataset.rowStep = String(rowH);

        svg.attr("viewBox", `0 0 ${totalW} ${totalH}`);
        svg.select("text.rb-hint").remove();

        let g = svg.select<SVGGElement>("g.rb-main");
        if (g.empty()) g = svg.append("g").attr("class", "rb-main");
        g.attr("transform", `translate(${margin.left},${margin.top})`);

        if (bars.length === 0) return;

        const series1 = bars.filter(bar => finite(bar.value1));
        const series2 = bars.filter(bar => finite(bar.value2));
        const has1 = series1.length > 0, has2 = series2.length > 0;

        const xScale1 = d3.scaleLinear().domain([0, max1 > 0 ? max1 : 1]).range([0, W]);
        const xScale2 = d3.scaleLinear().domain([0, max2 > 0 ? max2 : 1]).range([0, W]);

        const tr = d3.transition().duration(duration).ease(d3.easeLinear);

        // Datum-based rank lookup — avoids index/position mismatch in D3 enter+update joins
        const rowLayouts = new Map<string, ReturnType<typeof dualBarRow>>(bars.map((bar, index) => [bar.category,
            dualBarRow(layout, index, {primary:finite(bar.value1),secondary:finite(bar.value2),secondaryFirst:this.sortBy === "v2"})]));

        // 计算 opacity：未选中时变灰，选中或无选择时正常
        const getOpacity = (d: DualBarData): number => {
            if (!this.highlightedCategories) return 1;
            return this.highlightedCategories.has(d.category) ? 1 : DIM_OPACITY;
        };

        const row = (d: DualBarData) => rowLayouts.get(d.category)!;
        const y1 = (d: DualBarData) => row(d).primaryY!;
        const y2 = (d: DualBarData) => row(d).secondaryY!;
        const h1 = (d: DualBarData) => row(d).primaryHeight;
        const h2 = (d: DualBarData) => row(d).secondaryHeight;
        const vc1 = (d: DualBarData) => y1(d) + h1(d) / 2;
        const vc2 = (d: DualBarData) => y2(d) + h2(d) / 2;

        // ── Bars: indicateur 1 ────────────────────────────────────────────
        const b1Upd = g.selectAll<SVGRectElement, DualBarData>("rect.bar1")
            .data(series1, d => d.category);

        b1Upd.exit().transition(tr).attr("width",0).attr("opacity",0).remove();

        b1Upd.enter().append("rect")
            .attr("class", "bar1")
            .attr("x", 0)
            .attr("y", d => y1(d))
            .attr("width", 0)
            .attr("height", subH)
            .attr("rx", 2)
            .attr("fill", COLOR1)
            .attr("opacity", d => getOpacity(d) * 0.85)
            .merge(b1Upd)
            .transition(tr)
            .attr("y", d => y1(d))
            .attr("height", d => h1(d))
            .attr("width", d => Math.max(0, xScale1(d.value1!)))
            .attr("opacity", d => getOpacity(d) * 0.85);

        // ── Bars: indicateur 2 ────────────────────────────────────────────
        const b2Upd = g.selectAll<SVGRectElement, DualBarData>("rect.bar2")
            .data(series2, d => d.category);

        b2Upd.exit().transition(tr).attr("width",0).attr("opacity",0).remove();

        b2Upd.enter().append("rect")
            .attr("class", "bar2")
            .attr("x", 0)
            .attr("y", d => y2(d))
            .attr("width", 0)
            .attr("height", subH)
            .attr("rx", 2)
            .attr("fill", COLOR2)
            .attr("opacity", d => getOpacity(d) * 0.85)
            .merge(b2Upd)
            .transition(tr)
            .attr("y", d => y2(d))
            .attr("height", d => h2(d))
            .attr("width", d => Math.max(0, xScale2(d.value2!)))
            .attr("opacity", d => getOpacity(d) * 0.85);

        // ── Category labels ────────────────────────────────────────────────
        const lblUpd = g.selectAll<SVGTextElement, DualBarData>("text.cat-label")
            .data(bars, d => d.category);

        lblUpd.exit().remove();

        lblUpd.enter().append("text")
            .attr("class", "cat-label")
            .attr("x", -6)
            .attr("text-anchor", "end")
            .attr("dominant-baseline", "central")
            .attr("font-size", "11px")
            .attr("fill", "#333")
          .merge(lblUpd)
            .text(d => d.category)
            .style("opacity", d => getOpacity(d))
            .transition(tr)
            .attr("y", d => row(d).center);

        // ── Value labels: indicateur 1 ────────────────────────────────────
        const v1Upd = g.selectAll<SVGTextElement, DualBarData>("text.val1")
            .data(series1, d => d.category);

        v1Upd.exit().remove();

        v1Upd.enter().append("text")
            .attr("class", "val1")
            .attr("text-anchor", "start")
            .attr("dominant-baseline", "central")
            .attr("font-size", "10px")
            .attr("fill", COLOR1)
            .style("opacity", d => getOpacity(d))
            .merge(v1Upd)
            .transition(tr)
            .attr("x", d => xScale1(d.value1!) + 4)
            .attr("y", d => vc1(d))
            .text(d => fmtVal(d.value1))
            .style("opacity", d => getOpacity(d));

        // ── Value labels: indicateur 2 ────────────────────────────────────
        const v2Upd = g.selectAll<SVGTextElement, DualBarData>("text.val2")
            .data(series2, d => d.category);

        v2Upd.exit().remove();

        v2Upd.enter().append("text")
            .attr("class", "val2")
            .attr("text-anchor", "start")
            .attr("dominant-baseline", "central")
            .attr("font-size", "10px")
            .attr("fill", COLOR2)
            .style("opacity", d => getOpacity(d))
            .merge(v2Upd)
            .transition(tr)
            .attr("x", d => xScale2(d.value2!) + 4)
            .attr("y", d => vc2(d))
            .text(d => fmtVal(d.value2))
            .style("opacity", d => getOpacity(d));

        // ── Trend arrows: indicateur 1 ────────────────────────────────────
        const ar1Upd = g.selectAll<SVGTextElement, DualBarData>("text.arr1")
            .data(series1, d => d.category);
        ar1Upd.exit().remove();
        const ar1All = ar1Upd.enter().append("text")
            .attr("class", "arr1")
            .attr("text-anchor", "start")
            .attr("dominant-baseline", "middle")
            .attr("font-size", "9px")
            .attr("pointer-events", "none")
            .attr("x", W + 6)
            .attr("y", d => vc1(d))
          .merge(ar1Upd);
        // fill/text set immediately (not animated) to avoid color interpolation artifacts
        ar1All
            .attr("fill", d => { const t = frame.trend?.get(d.category)?.[0] ?? 0; return t > 0 ? "#5ca85c" : t < 0 ? "#d45c5c" : "transparent"; })
            .text(d => { const t = frame.trend?.get(d.category)?.[0] ?? 0; return t > 0 ? "↑" : t < 0 ? "↓" : ""; })
            .style("opacity", d => getOpacity(d));
        ar1All.transition(tr)
            .attr("x", W + 6)
            .attr("y", d => vc1(d))
            .style("opacity", d => getOpacity(d));

        // ── Trend arrows: indicateur 2 ────────────────────────────────────
        const ar2Upd = g.selectAll<SVGTextElement, DualBarData>("text.arr2")
            .data(series2, d => d.category);
        ar2Upd.exit().remove();
        const ar2All = ar2Upd.enter().append("text")
            .attr("class", "arr2")
            .attr("text-anchor", "start")
            .attr("dominant-baseline", "middle")
            .attr("font-size", "9px")
            .attr("pointer-events", "none")
            .attr("x", W + 20)
            .attr("y", d => vc2(d))
          .merge(ar2Upd);
        ar2All
            .attr("fill", d => { const t = frame.trend?.get(d.category)?.[1] ?? 0; return t > 0 ? "#5ca85c" : t < 0 ? "#d45c5c" : "transparent"; })
            .text(d => { const t = frame.trend?.get(d.category)?.[1] ?? 0; return t > 0 ? "↑" : t < 0 ? "↓" : ""; })
            .style("opacity", d => getOpacity(d));
        ar2All.transition(tr)
            .attr("x", W + 20)
            .attr("y", d => vc2(d))
            .style("opacity", d => getOpacity(d));

        // A single primary (or available secondary) value axis stays at the top.
        const topIs2 = has2 && !has1;
        const topScale = topIs2 ? xScale2 : xScale1;
        const topColor = topIs2 ? COLOR2  : COLOR1;

        let axTop = g.select<SVGGElement>("g.axis-top");
        if (axTop.empty()) axTop = g.append("g").attr("class", "axis-top");
        axTop.attr("transform", "translate(0,0)");
        axTop.transition(tr).call(
            d3.axisTop(topScale).tickValues(endTicks(topScale.ticks(5), topScale.domain()[1])).tickFormat(d => d3.format(".4~s")(+d)) as never
        );
        axTop.select("path").attr("stroke", topColor);
        axTop.selectAll<SVGLineElement, unknown>("line").attr("stroke", topColor);
        axTop.selectAll<SVGTextElement, unknown>("text").attr("fill", topColor).attr("font-size", "10px");

        g.selectAll("g.axis-bot,text.hdr1,text.hdr2").interrupt().remove();

        this.outPanel.style.top = `${margin.top + 5}px`;
        this.outPanel.style.maxHeight = `${H - 10}px`;
        this.renderOutPanel(bars, frame.allBars);
    }

    private renderOutPanel(visibleBars: DualBarData[], allBars: DualBarData[]): void {
        if (!this.highlightedCategories || this.highlightedCategories.size === 0) {
            this.outPanel.style.display = "none";
            return;
        }
        const sortedAll = [...allBars].sort((a, b) =>
            this.sortBy === "v1" ? (b.value1 ?? -Infinity) - (a.value1 ?? -Infinity) : (b.value2 ?? -Infinity) - (a.value2 ?? -Infinity)
        );
        const visibleSet = new Set(visibleBars.map(b => b.category));
        const outOfView = sortedAll
            .map((b, i) => ({ ...b, rank: i + 1 }))
            .filter(b => this.highlightedCategories!.has(b.category) && !visibleSet.has(b.category));
        if (outOfView.length === 0) { this.outPanel.style.display = "none"; return; }
        this.outPanel.style.display = "block";
        this.outPanel.innerHTML =
            `<div class="rb-out-title">Hors top ${visibleBars.length}</div>` +
            outOfView.map(b =>
                `<div class="rb-out-row">` +
                `<span class="rb-out-rank">#${b.rank}</span>` +
                `<span class="rb-out-name">${b.category}</span>` +
                `<span class="rb-out-val" style="color:#9467bd">${fmtVal(b.value1)}</span>` +
                `<span class="rb-out-val" style="color:#17becf">${fmtVal(b.value2)}</span>` +
                `</div>`
            ).join("");
    }
}

function fmtVal(v: number | null): string {
    if (!Number.isFinite(v)) return "â€”";
    v = v as number;
    const abs = Math.abs(v);
    if (abs >= 1e9) return d3.format(".2s")(v);
    if (abs >= 1e6) return d3.format(".3s")(v);
    if (abs >= 1e3) return d3.format(",.0f")(v);
    return d3.format(".1f")(v);
}
