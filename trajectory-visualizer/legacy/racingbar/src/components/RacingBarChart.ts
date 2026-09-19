"use strict";

import * as d3 from "d3";

export interface BarData {
    category: string;
    value: number;
    color: string;
}

export interface MeasureValue {
    name: string;
    value: number;
    pct: number;
}

export interface MultiBarData {
    category: string;
    categoryColor: string;
    measures: MeasureValue[];
    sortScore: number;
}

export const MEASURE_COLORS = [
    "#4e79a7", "#f28e2b", "#e15759", "#76b7b2", "#59a14f",
    "#edc948", "#b07aa1", "#ff9da7", "#9c755f", "#bab0ac"
];

export class RacingBarChart {
    private svg: d3.Selection<SVGSVGElement, unknown, null, undefined>;
    private container: HTMLElement;
    private topN: number;

    constructor(container: HTMLElement, topN: number = 10) {
        this.container = container;
        this.topN = topN;
        this.svg = d3.select(container)
            .append("svg")
            .attr("width", "100%")
            .attr("height", "100%");
    }

    public setTopN(n: number) {
        this.topN = n;
    }

    public renderMulti(
        data: MultiBarData[],
        yearLabel: string,
        measureNames: string[],
        globalMaxes: Record<string, number>,
        duration: number = 600
    ) {
        const width = this.container.clientWidth || 400;
        const height = this.container.clientHeight || 300;

        const nMeasures = Math.max(1, measureNames.length);
        const margin = { top: 28, right: 120, bottom: 30, left: 150 };
        const innerWidth = width - margin.left - margin.right;
        const innerHeight = height - margin.top - margin.bottom;

        const rowHeight = Math.max(8, Math.floor(innerHeight / this.topN));
        const subBarH = Math.max(4, Math.floor((rowHeight - 8) / nMeasures) - 1);

        this.svg.attr("width", width).attr("height", height);

        // Remove any hint that was shown while fields were missing
        this.svg.select("text.rb-hint").remove();

        // The dominant indicator (largest globalMax) sets the shared x-axis
        const sharedMax = Math.max(1, ...Object.values(globalMaxes));

        this.renderLegend(measureNames, globalMaxes, margin.left);

        let g = this.svg.select<SVGGElement>("g.rb-main");
        if (g.empty()) {
            g = this.svg.append("g")
                .attr("class", "rb-main")
                .attr("transform", `translate(${margin.left},${margin.top})`);
        }

        // Normalized x scale: 0 = no value, 1 = sharedMax
        const xScale = d3.scaleLinear().domain([0, 1]).range([0, innerWidth]);

        // Vertical gridlines (no labels — labels are in the shared bottom axis)
        let axisG = g.select<SVGGElement>("g.rb-xaxis");
        if (axisG.empty()) axisG = g.append("g").attr("class", "rb-xaxis");
        axisG.selectAll("*").remove();
        [0.25, 0.5, 0.75, 1].forEach(tick => {
            axisG.append("line")
                .attr("x1", xScale(tick)).attr("x2", xScale(tick))
                .attr("y1", 0).attr("y2", innerHeight)
                .attr("stroke", "#dee2e6").attr("stroke-width", 1)
                .attr("stroke-dasharray", "3,3");
        });

        const yPos = (category: string): number => {
            const idx = data.findIndex(d => d.category === category);
            return idx >= 0 ? idx * rowHeight : innerHeight + rowHeight;
        };

        // Category labels
        const catLabels = g.selectAll<SVGTextElement, MultiBarData>("text.rb-cat-label")
            .data(data, d => d.category);

        catLabels.enter()
            .append("text")
            .attr("class", "rb-cat-label")
            .attr("x", -8)
            .attr("text-anchor", "end")
            .attr("dominant-baseline", "middle")
            .attr("font-size", "11px")
            .attr("y", d => yPos(d.category) + rowHeight / 2)
            .merge(catLabels)
            .transition().duration(duration).ease(d3.easeLinear)
            .attr("y", d => yPos(d.category) + rowHeight / 2)
            .attr("fill", d => d.categoryColor)
            .text(d => d.category);

        catLabels.exit().remove();

        // Rank numbers
        const rankEntries = data.map((d, i) => ({
            category: d.category,
            rank: i + 1,
            rowY: yPos(d.category)
        }));

        const rankLabels = g.selectAll<SVGTextElement, typeof rankEntries[0]>("text.rb-rank")
            .data(rankEntries, d => d.category);

        rankLabels.enter()
            .append("text")
            .attr("class", "rb-rank")
            .attr("text-anchor", "end")
            .attr("dominant-baseline", "middle")
            .attr("font-size", "9px")
            .attr("fill", "#adb5bd")
            .attr("x", -(margin.left - 10))
            .attr("y", d => d.rowY + rowHeight / 2)
            .merge(rankLabels)
            .transition().duration(duration).ease(d3.easeLinear)
            .attr("y", d => d.rowY + rowHeight / 2)
            .text(d => `${d.rank}.`);

        rankLabels.exit().remove();

        // Sub-bars (one thin bar per category × measure)
        type SubBar = {
            key: string;
            category: string;
            mi: number;
            pct: number;
            value: number;
            color: string;
            rowY: number;
        };

        const subBars: SubBar[] = [];
        data.forEach(d => {
            d.measures.forEach((m, mi) => {
                subBars.push({
                    key: `${d.category}__${m.name}`,
                    category: d.category,
                    mi,
                    pct: Math.max(0, Math.min(1, m.pct)),
                    value: m.value,
                    color: MEASURE_COLORS[mi % MEASURE_COLORS.length],
                    rowY: yPos(d.category)
                });
            });
        });

        const subY = (sb: SubBar) => sb.rowY + 3 + sb.mi * (subBarH + 1);

        const bars = g.selectAll<SVGRectElement, SubBar>("rect.rb-subbar")
            .data(subBars, d => d.key);

        bars.enter()
            .append("rect")
            .attr("class", "rb-subbar")
            .attr("x", 0)
            .attr("y", d => subY(d))
            .attr("height", subBarH)
            .attr("width", 0)
            .attr("fill", d => d.color)
            .attr("rx", 2)
            .merge(bars)
            .transition().duration(duration).ease(d3.easeLinear)
            .attr("y", d => subY(d))
            .attr("width", d => xScale(d.pct))
            .attr("fill", d => d.color);

        bars.exit().transition().duration(duration).attr("width", 0).remove();

        // Value labels at the right end of each sub-bar
        const valLabels = g.selectAll<SVGTextElement, SubBar>("text.rb-val-label")
            .data(subBars, d => d.key);

        valLabels.enter()
            .append("text")
            .attr("class", "rb-val-label")
            .attr("text-anchor", "start")
            .attr("dominant-baseline", "middle")
            .attr("font-size", "9px")
            .attr("fill", "#6c757d")
            .attr("x", d => xScale(d.pct) + 4)
            .attr("y", d => subY(d) + subBarH / 2)
            .merge(valLabels)
            .transition().duration(duration).ease(d3.easeLinear)
            .attr("x", d => xScale(d.pct) + 4)
            .attr("y", d => subY(d) + subBarH / 2)
            .text(d => d.pct > 0.02 ? this.formatValue(d.value) : "");

        valLabels.exit().remove();

        // Year watermark
        let yearText = g.select<SVGTextElement>("text.rb-watermark");
        if (yearText.empty()) yearText = g.append("text").attr("class", "rb-watermark");
        yearText
            .attr("x", innerWidth).attr("y", innerHeight)
            .attr("text-anchor", "end").attr("dominant-baseline", "auto")
            .attr("font-size", "48px").attr("font-weight", "700")
            .attr("fill", "#e9ecef").text(yearLabel);

        // Single shared x-axis at the bottom showing actual values of the dominant indicator
        let bottomAxis = g.select<SVGGElement>("g.rb-bottom-axis");
        if (bottomAxis.empty()) bottomAxis = g.append("g").attr("class", "rb-bottom-axis");
        bottomAxis.selectAll("*").remove();

        const axisY = innerHeight + 6;

        // Baseline
        bottomAxis.append("line")
            .attr("x1", 0).attr("x2", innerWidth)
            .attr("y1", axisY).attr("y2", axisY)
            .attr("stroke", "#adb5bd").attr("stroke-width", 1);

        // Tick marks + labels at 0%, 25%, 50%, 75%, 100% of sharedMax
        const axisTicks: Array<{ t: number; anchor: "start" | "middle" | "end" }> = [
            { t: 0,    anchor: "start"  },
            { t: 0.25, anchor: "middle" },
            { t: 0.5,  anchor: "middle" },
            { t: 0.75, anchor: "middle" },
            { t: 1,    anchor: "end"    }
        ];

        axisTicks.forEach(({ t, anchor }) => {
            bottomAxis.append("line")
                .attr("x1", xScale(t)).attr("x2", xScale(t))
                .attr("y1", axisY).attr("y2", axisY + 4)
                .attr("stroke", "#adb5bd").attr("stroke-width", 1);

            bottomAxis.append("text")
                .attr("x", xScale(t))
                .attr("y", axisY + 13)
                .attr("text-anchor", anchor)
                .attr("dominant-baseline", "middle")
                .attr("font-size", "9px")
                .attr("fill", "#6c757d")
                .text(this.formatValue(sharedMax * t));
        });
    }

    public showHint(message: string) {
        const w = this.container.clientWidth || 400;
        const h = this.container.clientHeight || 300;
        this.svg.attr("width", w).attr("height", h);
        // Clear any chart content so the hint is unobstructed
        this.svg.select("g.rb-main").selectAll("*").remove();
        this.svg.select("g.rb-legend").selectAll("*").remove();
        let hint = this.svg.select<SVGTextElement>("text.rb-hint");
        if (hint.empty()) hint = this.svg.append("text").attr("class", "rb-hint");
        hint.attr("x", w / 2).attr("y", h / 2)
            .attr("text-anchor", "middle").attr("dominant-baseline", "middle")
            .attr("font-size", "12px").attr("fill", "#adb5bd")
            .text(message);
    }

    private renderLegend(
        measureNames: string[],
        globalMaxes: Record<string, number>,
        leftMargin: number
    ) {
        let legend = this.svg.select<SVGGElement>("g.rb-legend");
        if (legend.empty()) {
            legend = this.svg.insert("g", ":first-child").attr("class", "rb-legend");
        }
        legend.selectAll("*").remove();

        let x = leftMargin;
        measureNames.forEach((name, i) => {
            const color = MEASURE_COLORS[i % MEASURE_COLORS.length];
            const maxLabel = this.formatValue(globalMaxes[name] ?? 0);

            legend.append("rect")
                .attr("x", x).attr("y", 6)
                .attr("width", 10).attr("height", 8)
                .attr("fill", color).attr("rx", 2);

            const label = `${name} (max: ${maxLabel})`;
            legend.append("text")
                .attr("x", x + 14).attr("y", 10)
                .attr("dominant-baseline", "middle")
                .attr("font-size", "10px")
                .attr("fill", "#495057")
                .text(label);

            x += 14 + label.length * 6.2 + 10;
        });
    }

    private formatValue(value: number): string {
        if (value === 0) return "0";
        if (Math.abs(value) >= 1_000_000_000) return (value / 1_000_000_000).toFixed(1) + "G";
        if (Math.abs(value) >= 1_000_000) return (value / 1_000_000).toFixed(1) + "M";
        if (Math.abs(value) >= 1_000) return (value / 1_000).toFixed(1) + "k";
        return value.toFixed(value % 1 === 0 ? 0 : 1);
    }
}
