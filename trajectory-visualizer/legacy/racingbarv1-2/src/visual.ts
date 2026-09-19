"use strict";

import powerbi from "powerbi-visuals-api";
import "./../style/visual.less";

import VisualConstructorOptions = powerbi.extensibility.visual.VisualConstructorOptions;
import VisualUpdateOptions = powerbi.extensibility.visual.VisualUpdateOptions;
import IVisual = powerbi.extensibility.visual.IVisual;

import {
    parseRacingBarDataCategorical,
    parseHighlightedRegions,
    buildAllFrames,
    interpolateToFrames,
    dataToFrame,
    ceilToNice5,
    AnimationFrame,
    YearSnapshot
} from "./models/racingBarParser";
import { RacingBarChart } from "./components/RacingBarChart";

const TOP_N_OPTIONS = [5, 10, 15, 20];
const STEPS = 30;
const INTERVAL_MS = 30;

export class Visual implements IVisual {
    private target: HTMLElement;
    private chartContainer: HTMLElement;
    private controlsContainer: HTMLElement;
    private chart: RacingBarChart;

    private colorMap: Map<string, string> = new Map();
    private frames: AnimationFrame[] = [];
    private frameIndex = 0;
    private playTimer: ReturnType<typeof setInterval> | null = null;
    private isPlaying = false;

    private topN = 10;
    private measureName = "";
    private axisMax = 0;

    private externalMode = false;
    private prevData: Map<string, number> = new Map();
    private extTimer: ReturnType<typeof setInterval> | null = null;
    private lastSnapshots: YearSnapshot[] = [];

    // 高亮状态：null = 无选择（全部正常），Set = 被选中的地区集合
    private highlightedRegions: Set<string> | null = null;

    private playBtn: HTMLButtonElement | null = null;
    private slider: HTMLInputElement | null = null;
    private yearLabel: HTMLSpanElement | null = null;

    private lastFrame: AnimationFrame | null = null;

    constructor(options: VisualConstructorOptions) {
        this.target = options.element;
        this.target.style.position = "relative";
        this.target.style.overflow = "hidden";

        this.controlsContainer = document.createElement("div");
        this.controlsContainer.className = "rb-controls";
        this.target.appendChild(this.controlsContainer);

        this.chartContainer = document.createElement("div");
        this.chartContainer.className = "rb-chart-area";
        this.target.appendChild(this.chartContainer);

        this.chart = new RacingBarChart(this.chartContainer);
    }

    public update(options: VisualUpdateOptions): void {
        const vp = options.viewport;
        if (vp) {
            this.target.style.width = `${vp.width}px`;
            this.target.style.height = `${vp.height}px`;
        }

        const isResizeOnly = options.type === powerbi.VisualUpdateType.Resize
            || options.type === powerbi.VisualUpdateType.ResizeEnd;
        if (isResizeOnly && this.lastFrame) {
            this.chart.render(this.lastFrame, this.measureName, this.axisMax, 0);
            return;
        }

        const dataView = options?.dataViews?.[0];

        // ── 改为 categorical ──────────────────────────────────────────────
        if (!dataView?.categorical) {
            this.chart.showHint("Ajoutez une colonne dans « Département / Région »");
            return;
        }

        // 读取高亮状态（地图选中区域时 Power BI 会填充 highlights 数组）
        this.highlightedRegions = parseHighlightedRegions(dataView);
        this.chart.setHighlight(this.highlightedRegions);

        // 如果只是高亮变化（数据本身没变），只更新高亮样式，不重建动画帧
        const isHighlightOnly = options.type === powerbi.VisualUpdateType.Data
            && this.lastSnapshots.length > 0
            && this.lastFrame != null;
        if (isHighlightOnly) {
            // 重新渲染当前帧以应用新的高亮状态
            this.renderFrame(this.lastFrame!, 0);
            return;
        }

        this.stopPlay();
        if (this.extTimer) { clearInterval(this.extTimer); this.extTimer = null; }

        // ── 使用新的 categorical parser ───────────────────────────────────
        const parsed = parseRacingBarDataCategorical(dataView);
        this.measureName = parsed.measureName;
        if (parsed.maxValue > this.axisMax) {
            this.axisMax = ceilToNice5(parsed.maxValue);
        }

        if (parsed.snapshots.length === 0) {
            this.chart.showHint("Aucune donnée valide — vérifiez les colonnes");
            return;
        }

        this.externalMode = parsed.snapshots.length === 1;

        if (this.externalMode) {
            this.runExternalMode(parsed.snapshots[0]);
        } else {
            this.runInternalMode(parsed.snapshots);
        }
    }

    private renderFrame(frame: AnimationFrame, duration: number): void {
        this.lastFrame = frame;
        this.chart.render(frame, this.measureName, this.axisMax, duration);
    }

    private runInternalMode(snapshots: YearSnapshot[]): void {
        this.lastSnapshots = snapshots;
        this.frames = buildAllFrames(snapshots, this.colorMap, this.topN, STEPS);
        this.frameIndex = 0;
        this.buildControls(true);
        if (this.frames.length > 0) {
            this.renderFrame(this.frames[0], 600);
            this.syncControls();
        }
    }

    private runExternalMode(snapshot: YearSnapshot): void {
        this.buildControls(false);
        if (this.prevData.size > 0) {
            const hasOverlap = [...snapshot.data.keys()].some(k => this.prevData.has(k));
            if (!hasOverlap) this.prevData = new Map();
        }
        const from = this.prevData.size > 0 ? this.prevData : snapshot.data;
        const frames = interpolateToFrames(
            from, snapshot.data, this.colorMap, this.topN, snapshot.year, STEPS
        );
        this.prevData = new Map(snapshot.data);

        let i = 0;
        this.extTimer = setInterval(() => {
            if (i >= frames.length) { clearInterval(this.extTimer!); this.extTimer = null; return; }
            this.renderFrame(frames[i++], INTERVAL_MS);
        }, INTERVAL_MS);
    }

    private buildControls(internal: boolean): void {
        this.controlsContainer.replaceChildren();
        this.playBtn = null;
        this.slider = null;
        this.yearLabel = null;

        const topNWrap = document.createElement("label");
        topNWrap.textContent = "Top ";
        const topNSel = document.createElement("select");
        topNSel.className = "rb-select";
        TOP_N_OPTIONS.forEach(n => {
            const opt = document.createElement("option");
            opt.value = String(n);
            opt.textContent = String(n);
            if (n === this.topN) opt.selected = true;
            topNSel.appendChild(opt);
        });
        topNSel.addEventListener("change", () => this.onTopNChange(parseInt(topNSel.value)));
        topNWrap.appendChild(topNSel);
        this.controlsContainer.appendChild(topNWrap);

        if (internal) {
            this.playBtn = document.createElement("button");
            this.playBtn.className = "rb-btn";
            this.playBtn.textContent = "▶";
            this.playBtn.addEventListener("click", () => this.togglePlay());
            this.controlsContainer.appendChild(this.playBtn);

            this.slider = document.createElement("input");
            this.slider.type = "range";
            this.slider.min = "0";
            this.slider.max = String(Math.max(0, this.frames.length - 1));
            this.slider.value = "0";
            this.slider.className = "rb-slider";
            this.slider.addEventListener("input", () => {
                this.stopPlay();
                this.frameIndex = parseInt(this.slider!.value);
                this.renderFrame(this.frames[this.frameIndex], 300);
                this.syncControls();
            });
            this.controlsContainer.appendChild(this.slider);

            this.yearLabel = document.createElement("span");
            this.yearLabel.className = "rb-year-label";
            this.controlsContainer.appendChild(this.yearLabel);
        } else {
            const lbl = document.createElement("span");
            lbl.className = "rb-timeline-label";
            lbl.textContent = "← Contrôlé par Timeline";
            this.controlsContainer.appendChild(lbl);
        }
    }

    private onTopNChange(n: number): void {
        this.topN = n;
        this.stopPlay();
        if (!this.externalMode && this.lastSnapshots.length > 0) {
            this.frames = buildAllFrames(this.lastSnapshots, this.colorMap, this.topN, STEPS);
            this.frameIndex = 0;
            if (this.slider) this.slider.max = String(Math.max(0, this.frames.length - 1));
            if (this.frames.length > 0) {
                this.renderFrame(this.frames[0], 300);
                this.syncControls();
            }
        } else if (this.externalMode && this.prevData.size > 0) {
            const frame = dataToFrame(this.prevData, this.colorMap, this.topN);
            this.renderFrame(frame, 300);
        }
    }

    private togglePlay(): void {
        if (this.isPlaying) { this.stopPlay(); } else { this.startPlay(); }
    }

    private startPlay(): void {
        this.isPlaying = true;
        if (this.playBtn) this.playBtn.textContent = "⏸";
        this.playTimer = setInterval(() => {
            this.frameIndex = this.frameIndex >= this.frames.length - 1 ? 0 : this.frameIndex + 1;
            this.renderFrame(this.frames[this.frameIndex], INTERVAL_MS);
            this.syncControls();
        }, INTERVAL_MS);
    }

    private stopPlay(): void {
        if (this.playTimer) { clearInterval(this.playTimer); this.playTimer = null; }
        this.isPlaying = false;
        if (this.playBtn) this.playBtn.textContent = "▶";
    }

    private syncControls(): void {
        if (this.slider) this.slider.value = String(this.frameIndex);
        if (this.yearLabel) this.yearLabel.textContent = this.frames[this.frameIndex]?.year ?? "";
    }

    public getFormattingModel(): powerbi.visuals.FormattingModel {
        return { cards: [] };
    }
}