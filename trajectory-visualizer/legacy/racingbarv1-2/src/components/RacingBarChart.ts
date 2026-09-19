"use strict";

import * as d3 from "d3";
import { AnimationFrame, BarData } from "../models/racingBarParser";

const MARGIN = { top: 32, right: 120, bottom: 48, left: 165 };

// 未被高亮时的透明度
const DIM_OPACITY = 0.2;

export class RacingBarChart {
    private container: HTMLElement;
    private outPanel: HTMLDivElement;
    private highlightedRegions: Set<string> | null = null;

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

    // visual.ts 在每次 update() 时调用此方法传入最新高亮状态
    setHighlight(regions: Set<string> | null): void {
        this.highlightedRegions = regions;
    }

    showHint(message: string): void {
        const svg = d3.select(this.container).select<SVGSVGElement>("svg");
        svg.selectAll("*").remove();
        svg.append("text")
            .attr("class", "rb-hint")
            .attr("x", "50%")
            .attr("y", "50%")
            .attr("text-anchor", "middle")
            .attr("dominant-baseline", "middle")
            .attr("fill", "#888")
            .attr("font-size", "14px")
            .text(message);
    }

    render(frame: AnimationFrame, measureName: string, maxValue: number, duration = 50): void {
        const { bars, year } = frame;
        const rect = this.container.getBoundingClientRect();
        const totalW = rect.width || 400;
        const totalH = rect.height || 300;
        const W = totalW - MARGIN.left - MARGIN.right;
        const H = totalH - MARGIN.top - MARGIN.bottom;

        const svg = d3.select(this.container).select<SVGSVGElement>("svg");
        svg.attr("viewBox", `0 0 ${totalW} ${totalH}`);
        svg.select("text.rb-hint").remove();

        let g = svg.select<SVGGElement>("g.rb-main");
        if (g.empty()) {
            g = svg.append("g").attr("class", "rb-main");
        }
        g.attr("transform", `translate(${MARGIN.left},${MARGIN.top})`);

        if (bars.length === 0) return;

        const n = bars.length;
        const rowH = Math.max(16, Math.min(50, (H - 20) / n));
        const barH = rowH * 0.72;

        const xScale = d3.scaleLinear()
            .domain([0, maxValue > 0 ? maxValue : 1])
            .range([0, W]);

        const tr = d3.transition().duration(duration).ease(d3.easeLinear);

        // 计算某个地区的 opacity
        // highlightedRegions = null  → 无选择 → 全部 1.0
        // highlightedRegions = Set   → 在集合里 → 1.0，不在 → DIM_OPACITY
        const getOpacity = (d: BarData): number => {
            if (!this.highlightedRegions) return 1;
            return this.highlightedRegions.has(d.category) ? 1 : DIM_OPACITY;
        };

        // --- Bars ---
        const barUpd = g.selectAll<SVGRectElement, BarData>("rect.bar")
            .data(bars, d => d.category);

        barUpd.exit().remove();

        barUpd.enter().append("rect")
            .attr("class", "bar")
            .attr("x", 0)
            .attr("y", (_, i) => i * rowH)
            .attr("width", 0)
            .attr("height", barH)
            .attr("rx", 3)
            .attr("fill", d => d.color)
            .style("opacity", d => getOpacity(d))
            .merge(barUpd)
            .attr("fill", d => d.color)
            .transition(tr)
            .attr("y", (_, i) => i * rowH)
            .attr("height", barH)
            .attr("width", d => Math.max(0, xScale(d.value)))
            .style("opacity", d => getOpacity(d));   // ← 高亮控制

        // --- Category labels ---
        const lblUpd = g.selectAll<SVGTextElement, BarData>("text.cat-label")
            .data(bars, d => d.category);

        lblUpd.exit().remove();

        lblUpd.enter().append("text")
            .attr("class", "cat-label")
            .attr("x", -6)
            .attr("text-anchor", "end")
            .attr("dominant-baseline", "middle")
            .attr("font-size", "12px")
            .attr("fill", "#333")
            .style("opacity", d => getOpacity(d))
            .merge(lblUpd)
            .transition(tr)
            .attr("y", (_, i) => i * rowH + barH / 2)
            .text(d => d.category)
            .style("opacity", d => getOpacity(d));   // ← 高亮控制

        // --- Value labels ---
        const valUpd = g.selectAll<SVGTextElement, BarData>("text.val-label")
            .data(bars, d => d.category);

        valUpd.exit().remove();

        valUpd.enter().append("text")
            .attr("class", "val-label")
            .attr("dominant-baseline", "middle")
            .attr("font-size", "11px")
            .attr("fill", "#555")
            .style("opacity", d => getOpacity(d))
            .merge(valUpd)
            .transition(tr)
            .attr("x", d => xScale(d.value) + 5)
            .attr("y", (_, i) => i * rowH + barH / 2)
            .text(d => fmtVal(d.value))
            .style("opacity", d => getOpacity(d));   // ← 高亮控制

        // --- X axis ---
        const axisY = n * rowH + 6;
        let axisG = g.select<SVGGElement>("g.x-axis");
        if (axisG.empty()) axisG = g.append("g").attr("class", "x-axis");
        axisG.attr("transform", `translate(0,${axisY})`);
        axisG.transition(tr).call(
            d3.axisBottom(xScale).ticks(5).tickFormat(d => d3.format(".2s")(+d)) as never
        );

        // --- Year watermark ---
        let wm = g.select<SVGTextElement>("text.year-wm");
        if (wm.empty()) {
            wm = g.append("text")
                .attr("class", "year-wm")
                .attr("text-anchor", "end")
                .attr("fill", "#ebebeb")
                .attr("font-weight", "bold")
                .attr("font-size", "80px")
                .attr("pointer-events", "none");
        }
        wm.attr("x", W).attr("y", n * rowH - 2).text(year);

        // --- Measure name header ---
        let hdr = g.select<SVGTextElement>("text.measure-hdr");
        if (hdr.empty()) {
            hdr = g.append("text")
                .attr("class", "measure-hdr")
                .attr("x", 0)
                .attr("y", -10)
                .attr("font-size", "12px")
                .attr("font-weight", "bold")
                .attr("fill", "#666");
        }
        hdr.text(measureName);

        this.outPanel.style.top = `${MARGIN.top + 5}px`;
        this.outPanel.style.maxHeight = `${H - 10}px`;
        this.renderOutPanel(bars, frame.allBars);
    }

    private renderOutPanel(visibleBars: BarData[], allBars: BarData[]): void {
        if (!this.highlightedRegions || this.highlightedRegions.size === 0) {
            this.outPanel.style.display = "none";
            return;
        }
        const visibleSet = new Set(visibleBars.map(b => b.category));
        const outOfView = allBars
            .map((b, i) => ({ ...b, rank: i + 1 }))
            .filter(b => this.highlightedRegions!.has(b.category) && !visibleSet.has(b.category));
        if (outOfView.length === 0) { this.outPanel.style.display = "none"; return; }
        this.outPanel.style.display = "block";
        this.outPanel.innerHTML =
            `<div class="rb-out-title">Hors top ${visibleBars.length}</div>` +
            outOfView.map(b =>
                `<div class="rb-out-row">` +
                `<span class="rb-out-rank">#${b.rank}</span>` +
                `<span class="rb-out-name">${b.category}</span>` +
                `<span class="rb-out-val">${fmtVal(b.value)}</span>` +
                `</div>`
            ).join("");
    }
}

function fmtVal(v: number): string {
    const abs = Math.abs(v);
    if (abs >= 1e9) return d3.format(".2s")(v);
    if (abs >= 1e6) return d3.format(".3s")(v);
    if (abs >= 1e3) return d3.format(",.0f")(v);
    return d3.format(".1f")(v);
}