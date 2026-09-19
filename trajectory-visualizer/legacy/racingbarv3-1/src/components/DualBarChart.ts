"use strict";

import * as d3 from "d3";
import { endTicks } from "../../../../lib/axis.mjs";
import { DualFrame, DualBarData } from "../models/dualBarParser";

const MARGIN = { top: 42, right: 86, bottom: 42, left: 150 };

/** Fixed color for each indicator — independent of category */
const COLOR1 = "#9467bd";   // Indicateur 1  →  top axis  (purple)
const COLOR2 = "#17becf";   // Indicateur 2  →  bottom axis (teal)

export class DualBarChart {
    private container: HTMLElement;
    private sortBy: "v1" | "v2" = "v1";

    setSortBy(key: "v1" | "v2"): void { this.sortBy = key; }

    constructor(container: HTMLElement) {
        this.container = container;
        d3.select(container)
            .append("svg")
            .attr("width", "100%")
            .attr("height", "100%");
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
        const { year } = frame;
        const bars = [...frame.bars].sort((a, b) =>
            this.sortBy === "v1" ? b.value1 - a.value1 : b.value2 - a.value2
        );
        const rect = this.container.getBoundingClientRect();
        const totalW = rect.width  || 400;
        const totalH = rect.height || 300;
        const W = totalW - MARGIN.left - MARGIN.right;
        const H = totalH - MARGIN.top  - MARGIN.bottom;

        const svg = d3.select(this.container).select<SVGSVGElement>("svg");
        svg.attr("viewBox", `0 0 ${totalW} ${totalH}`);
        svg.select("text.rb-hint").remove();

        let g = svg.select<SVGGElement>("g.rb-main");
        if (g.empty()) g = svg.append("g").attr("class", "rb-main");
        g.attr("transform", `translate(${MARGIN.left},${MARGIN.top})`);

        if (bars.length === 0) return;

        const n      = bars.length;
        const rowH   = Math.max(14, Math.min(60, (H - 4) / n));
        const subH   = rowH * 0.42;
        const gapY   = rowH * 0.10;

        const xScale1 = d3.scaleLinear().domain([0, max1 > 0 ? max1 : 1]).range([0, W]);
        const xScale2 = d3.scaleLinear().domain([0, max2 > 0 ? max2 : 1]).range([0, W]);

        const tr = d3.transition().duration(duration).ease(d3.easeLinear);

        // The sorting indicator always renders in the top slot; the other goes to the bottom slot.
        const s2 = this.sortBy === "v2";
        const y1 = (i: number) => i * rowH + (s2 ? subH + gapY : 0);
        const y2 = (i: number) => i * rowH + (s2 ? 0 : subH + gapY);
        const vc1 = (i: number) => y1(i) + subH / 2;
        const vc2 = (i: number) => y2(i) + subH / 2;

        // ── Bars: indicateur 1 ────────────────────────────────────────────
        const b1Upd = g.selectAll<SVGRectElement, DualBarData>("rect.bar1")
            .data(bars, d => d.category);

        b1Upd.exit().remove();

        b1Upd.enter().append("rect")
            .attr("class", "bar1")
            .attr("x", 0)
            .attr("y", (_, i) => y1(i))
            .attr("width", 0)
            .attr("height", subH)
            .attr("rx", 2)
            .attr("fill", COLOR1)
            .attr("opacity", 0.85)
          .merge(b1Upd)
            .transition(tr)
            .attr("y", (_, i) => y1(i))
            .attr("height", subH)
            .attr("width", d => Math.max(0, xScale1(d.value1)));

        // ── Bars: indicateur 2 ────────────────────────────────────────────
        const b2Upd = g.selectAll<SVGRectElement, DualBarData>("rect.bar2")
            .data(bars, d => d.category);

        b2Upd.exit().remove();

        b2Upd.enter().append("rect")
            .attr("class", "bar2")
            .attr("x", 0)
            .attr("y", (_, i) => y2(i))
            .attr("width", 0)
            .attr("height", subH)
            .attr("rx", 2)
            .attr("fill", COLOR2)
            .attr("opacity", 0.85)
          .merge(b2Upd)
            .transition(tr)
            .attr("y", (_, i) => y2(i))
            .attr("height", subH)
            .attr("width", d => Math.max(0, xScale2(d.value2)));

        // ── Category labels ────────────────────────────────────────────────
        const lblUpd = g.selectAll<SVGTextElement, DualBarData>("text.cat-label")
            .data(bars, d => d.category);

        lblUpd.exit().remove();

        lblUpd.enter().append("text")
            .attr("class", "cat-label")
            .attr("x", -6)
            .attr("text-anchor", "end")
            .attr("font-size", "11px")
            .attr("fill", "#333")
          .merge(lblUpd)
            .attr("dominant-baseline", "middle")
            .attr("y", (_, i) => i * rowH + (subH * 2 + gapY) / 2)
            .text(d => d.category);

        // ── Value labels: indicateur 1 ────────────────────────────────────
        const v1Upd = g.selectAll<SVGTextElement, DualBarData>("text.val1")
            .data(bars, d => d.category);

        v1Upd.exit().remove();

        v1Upd.enter().append("text")
            .attr("class", "val1")
            .attr("text-anchor", "start")
            .attr("dominant-baseline", "middle")
            .attr("font-size", "10px")
            .attr("fill", COLOR1)
          .merge(v1Upd)
            .transition(tr)
            .attr("x", d => xScale1(d.value1) + 4)
            .attr("y", (_, i) => vc1(i))
            .text(d => fmtVal(d.value1));

        // ── Value labels: indicateur 2 ────────────────────────────────────
        const v2Upd = g.selectAll<SVGTextElement, DualBarData>("text.val2")
            .data(bars, d => d.category);

        v2Upd.exit().remove();

        v2Upd.enter().append("text")
            .attr("class", "val2")
            .attr("text-anchor", "start")
            .attr("dominant-baseline", "middle")
            .attr("font-size", "10px")
            .attr("fill", COLOR2)
          .merge(v2Upd)
            .transition(tr)
            .attr("x", d => xScale2(d.value2) + 4)
            .attr("y", (_, i) => vc2(i))
            .text(d => fmtVal(d.value2));

        // ── Trend arrows: indicateur 1 ────────────────────────────────────
        const ar1Upd = g.selectAll<SVGTextElement, DualBarData>("text.arr1")
            .data(bars, d => d.category);
        ar1Upd.exit().remove();
        ar1Upd.enter().append("text")
            .attr("class", "arr1")
            .attr("text-anchor", "start")
            .attr("dominant-baseline", "middle")
            .attr("font-size", "9px")
            .attr("pointer-events", "none")
          .merge(ar1Upd)
            .transition(tr)
            .attr("x", W + 6)
            .attr("y", (_, i) => vc1(i))
            .attr("fill", d => { const t = frame.trend?.get(d.category)?.[0] ?? 0; return t > 0 ? "#5ca85c" : t < 0 ? "#d45c5c" : "transparent"; })
            .text(d => { const t = frame.trend?.get(d.category)?.[0] ?? 0; return t > 0 ? "↑" : t < 0 ? "↓" : ""; });

        // ── Trend arrows: indicateur 2 ────────────────────────────────────
        const ar2Upd = g.selectAll<SVGTextElement, DualBarData>("text.arr2")
            .data(bars, d => d.category);
        ar2Upd.exit().remove();
        ar2Upd.enter().append("text")
            .attr("class", "arr2")
            .attr("text-anchor", "start")
            .attr("dominant-baseline", "middle")
            .attr("font-size", "9px")
            .attr("pointer-events", "none")
          .merge(ar2Upd)
            .transition(tr)
            .attr("x", W + 20)
            .attr("y", (_, i) => vc2(i))
            .attr("fill", d => { const t = frame.trend?.get(d.category)?.[1] ?? 0; return t > 0 ? "#5ca85c" : t < 0 ? "#d45c5c" : "transparent"; })
            .text(d => { const t = frame.trend?.get(d.category)?.[1] ?? 0; return t > 0 ? "↑" : t < 0 ? "↓" : ""; });

        // ── Axes — sorting indicator always on top ────────────────────────
        const axBotY = n * rowH;
        const topScale = s2 ? xScale2 : xScale1;
        const topColor = s2 ? COLOR2  : COLOR1;
        const botScale = s2 ? xScale1 : xScale2;
        const botColor = s2 ? COLOR1  : COLOR2;

        let axTop = g.select<SVGGElement>("g.axis-top");
        if (axTop.empty()) axTop = g.append("g").attr("class", "axis-top");
        axTop.attr("transform", "translate(0,0)");
        axTop.transition(tr).call(
            d3.axisTop(topScale).tickValues(endTicks(topScale.ticks(5), topScale.domain()[1])).tickFormat(d => d3.format(".4~s")(+d)) as never
        );
        axTop.select("path").attr("stroke", topColor);
        axTop.selectAll<SVGLineElement, unknown>("line").attr("stroke", topColor);
        axTop.selectAll<SVGTextElement, unknown>("text").attr("fill", topColor).attr("font-size", "10px");

        let axBot = g.select<SVGGElement>("g.axis-bot");
        if (axBot.empty()) axBot = g.append("g").attr("class", "axis-bot");
        axBot.attr("transform", `translate(0,${axBotY})`);
        axBot.transition(tr).call(
            d3.axisBottom(botScale).tickValues(endTicks(botScale.ticks(5), botScale.domain()[1])).tickFormat(d => d3.format(".4~s")(+d)) as never
        );
        axBot.select("path").attr("stroke", botColor);
        axBot.selectAll<SVGLineElement, unknown>("line").attr("stroke", botColor);
        axBot.selectAll<SVGTextElement, unknown>("text").attr("fill", botColor).attr("font-size", "10px");

        // ── Measure name headers ───────────────────────────────────────────
        let hdr1 = g.select<SVGTextElement>("text.hdr1");
        if (hdr1.empty()) {
            hdr1 = g.append("text").attr("class", "hdr1")
                .attr("text-anchor", "end")
                .attr("font-size", "11px").attr("font-weight", "bold")
                .attr("fill", COLOR1);
        }
        hdr1.attr("x", W)
            .attr("y", s2 ? axBotY + MARGIN.bottom - 8 : -MARGIN.top + 14)
            .text(measure1Name);

        let hdr2 = g.select<SVGTextElement>("text.hdr2");
        if (hdr2.empty()) {
            hdr2 = g.append("text").attr("class", "hdr2")
                .attr("text-anchor", "end")
                .attr("font-size", "11px").attr("font-weight", "bold")
                .attr("fill", COLOR2);
        }
        hdr2.attr("x", W)
            .attr("y", s2 ? -MARGIN.top + 14 : axBotY + MARGIN.bottom - 8)
            .text(measure2Name);

        // ── Year watermark ─────────────────────────────────────────────────
        let wm = g.select<SVGTextElement>("text.year-wm");
        if (wm.empty()) {
            wm = g.append("text").attr("class", "year-wm")
                .attr("text-anchor", "end")
                .attr("fill", "#ebebeb")
                .attr("font-weight", "bold")
                .attr("font-size", "80px")
                .attr("pointer-events", "none");
        }
        wm.attr("x", W).attr("y", axBotY - 2).text(year);
    }
}

function fmtVal(v: number): string {
    const abs = Math.abs(v);
    if (abs >= 1e9) return d3.format(".2s")(v);
    if (abs >= 1e6) return d3.format(".3s")(v);
    if (abs >= 1e3) return d3.format(",.0f")(v);
    return d3.format(".1f")(v);
}
