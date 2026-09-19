"use strict";

import powerbi from "powerbi-visuals-api";
import "./../style/visual.less";

import VisualConstructorOptions = powerbi.extensibility.visual.VisualConstructorOptions;
import VisualUpdateOptions      = powerbi.extensibility.visual.VisualUpdateOptions;
import IVisual                  = powerbi.extensibility.visual.IVisual;

import {
    parseDualBarData,
    buildAllDualFrames,
    interpolateDualFrames,
    ceilToNice,
    DualFrame,
    DualSnapshot
} from "./models/dualBarParser";
import { DualBarChart } from "./components/DualBarChart";

const STEPS         = 30;
const INTERVAL_MS   = 30;
const TOP_N_OPTIONS = [5, 10, 15, 20];

export class Visual implements IVisual {
    private target: HTMLElement;
    private chartContainer: HTMLElement;
    private controlsContainer: HTMLElement;
    private chart: DualBarChart;

    private frames: DualFrame[] = [];
    private frameIndex = 0;
    private playTimer: ReturnType<typeof setInterval> | null = null;
    private isPlaying = false;

    private measure1Name = "";
    private measure2Name = "";
    private globalMax1   = 0;
    private globalMax2   = 0;

    private topN            = 10;
    private sortBy          : "v1" | "v2" = "v1";

    private externalMode    = false;
    private prevData        : Map<string, [number, number]> = new Map();
    private prevCategories  : string[] = [];
    private extTimer        : ReturnType<typeof setInterval> | null = null;
    private lastSnapshots   : DualSnapshot[] = [];

    private playBtn   : HTMLButtonElement | null = null;
    private slider    : HTMLInputElement  | null = null;
    private yearLabel : HTMLSpanElement   | null = null;
    private lastFrame : DualFrame         | null = null;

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

        this.chart = new DualBarChart(this.chartContainer);
    }

    public update(options: VisualUpdateOptions): void {
        const vp = options.viewport;
        if (vp) {
            this.target.style.width  = `${vp.width}px`;
            this.target.style.height = `${vp.height}px`;
        }

        const isResizeOnly = options.type === powerbi.VisualUpdateType.Resize
                          || options.type === powerbi.VisualUpdateType.ResizeEnd;
        if (isResizeOnly && this.lastFrame) {
            this.renderFrame(this.lastFrame, 0);
            return;
        }

        const dataView = options?.dataViews?.[0];
        if (!dataView?.matrix) {
            this.chart.showHint("Ajoutez Région, Année et les deux indicateurs");
            return;
        }

        const matrix = dataView.matrix;
        const nValues = matrix.valueSources?.length ?? 0;
        if (nValues === 0) {
            this.chart.showHint("Ajoutez Indicateur 1 et Indicateur 2");
            return;
        }

        this.stopPlay();
        if (this.extTimer) { clearInterval(this.extTimer); this.extTimer = null; }

        const parsed = parseDualBarData(dataView);
        this.measure1Name = parsed.measure1Name;
        this.measure2Name = parsed.measure2Name;
        this.globalMax1 = ceilToNice(parsed.globalMax1);
        this.globalMax2 = ceilToNice(parsed.globalMax2);

        if (parsed.snapshots.length === 0) {
            const rowLevels = matrix.rows?.levels?.length ?? 0;
            if (rowLevels === 0) {
                this.chart.showHint("Ajoutez la colonne Région / Département");
            } else {
                this.chart.showHint("Indicateurs sans valeurs numériques — vérifiez le type des colonnes (Σ)");
            }
            return;
        }

        this.externalMode = parsed.snapshots.length === 1;

        if (this.externalMode) {
            this.runExternalMode(parsed.snapshots[0]);
        } else {
            this.runInternalMode(parsed.snapshots);
        }
    }

    // ── Unified render entry — always keeps lastFrame in sync ────────────
    private renderFrame(frame: DualFrame, duration: number): void {
        this.lastFrame = frame;
        this.chart.render(
            frame,
            this.measure1Name, this.measure2Name,
            this.globalMax1,   this.globalMax2,
            duration
        );
    }

    private runInternalMode(snapshots: DualSnapshot[]): void {
        this.lastSnapshots = snapshots;
        this.frames        = buildAllDualFrames(snapshots, STEPS, this.topN);
        this.frameIndex    = 0;
        this.buildControls(true);
        if (this.frames.length > 0) {
            this.renderFrame(this.frames[0], 600);
            this.syncControls();
        }
    }

    private runExternalMode(snapshot: DualSnapshot): void {
        this.buildControls(false);
        if (this.prevCategories.length > 0) {
            const newCatSet = new Set(snapshot.categories);
            const hasOverlap = this.prevCategories.some(k => newCatSet.has(k));
            if (!hasOverlap) { this.prevData = new Map(); this.prevCategories = []; }
        }
        // If filter was cleared (new categories appeared), jump immediately without animation
        if (this.prevData.size > 0 && snapshot.categories.some(k => !this.prevData.has(k))) {
            this.prevData       = new Map(snapshot.data);
            this.prevCategories = snapshot.categories;
            const cats = this.topN >= snapshot.categories.length
                ? snapshot.categories
                : [...snapshot.categories]
                    .sort((a, b) => {
                        const [a1, a2] = snapshot.data.get(a) ?? [0, 0];
                        const [b1, b2] = snapshot.data.get(b) ?? [0, 0];
                        return Math.max(b1, b2) - Math.max(a1, a2);
                    })
                    .slice(0, this.topN);
            this.renderFrame({
                bars: cats.map(cat => { const [v1, v2] = snapshot.data.get(cat) ?? [0, 0] as [number, number]; return { category: cat, value1: v1, value2: v2 }; }),
                year: snapshot.year
            }, 0);
            return;
        }

        // Compute value trend: current snapshot vs previous
        const trend = new Map<string, [number, number]>();
        if (this.prevData.size > 0) {
            for (const cat of snapshot.categories) {
                const [p1, p2] = this.prevData.get(cat) ?? [0, 0];
                const [n1, n2] = snapshot.data.get(cat) ?? [0, 0];
                trend.set(cat, [Math.sign(n1 - p1), Math.sign(n2 - p2)]);
            }
        }

        const from = this.prevData.size > 0 ? this.prevData : snapshot.data;
        const cats = this.prevCategories.length > 0 ? this.prevCategories : snapshot.categories;
        const frames = interpolateDualFrames(from, snapshot.data, cats, snapshot.year, STEPS, this.topN);
        if (trend.size > 0) frames.forEach(f => f.trend = trend);
        this.prevData       = new Map(snapshot.data);
        this.prevCategories = snapshot.categories;

        let i = 0;
        this.extTimer = setInterval(() => {
            if (i >= frames.length) { clearInterval(this.extTimer!); this.extTimer = null; return; }
            this.renderFrame(frames[i++], INTERVAL_MS);
        }, INTERVAL_MS);
    }

    private onTopNChange(n: number): void {
        this.topN = n;
        this.stopPlay();
        if (!this.externalMode && this.lastSnapshots.length > 0) {
            this.frames     = buildAllDualFrames(this.lastSnapshots, STEPS, this.topN);
            this.frameIndex = 0;
            if (this.slider) this.slider.max = String(Math.max(0, this.frames.length - 1));
            if (this.frames.length > 0) {
                this.renderFrame(this.frames[0], 300);
                this.syncControls();
            }
        } else if (this.externalMode && this.prevData.size > 0) {
            const cats = this.topN >= this.prevCategories.length
                ? this.prevCategories
                : [...this.prevCategories]
                    .sort((a, b) => {
                        const [a1, a2] = this.prevData.get(a) ?? [0, 0];
                        const [b1, b2] = this.prevData.get(b) ?? [0, 0];
                        return Math.max(b1, b2) - Math.max(a1, a2);
                    })
                    .slice(0, this.topN);
            const frame = { bars: cats.map(cat => {
                const [v1, v2] = this.prevData.get(cat) ?? [0, 0] as [number, number];
                return { category: cat, value1: v1, value2: v2 };
            }), year: this.lastFrame?.year ?? "" };
            this.renderFrame(frame, 300);
        }
    }

    private buildControls(internal: boolean): void {
        this.controlsContainer.replaceChildren();
        this.playBtn   = null;
        this.slider    = null;
        this.yearLabel = null;

        // Top N selector (both modes)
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

        const sortBtn = document.createElement("button");
        sortBtn.className = "rb-btn";
        sortBtn.textContent = `Tri: ${this.sortBy === "v1" ? "Ind.1" : "Ind.2"}`;
        sortBtn.addEventListener("click", () => {
            this.sortBy = this.sortBy === "v1" ? "v2" : "v1";
            sortBtn.textContent = `Tri: ${this.sortBy === "v1" ? "Ind.1" : "Ind.2"}`;
            this.chart.setSortBy(this.sortBy);
            if (this.lastFrame) this.renderFrame(this.lastFrame, 0);
        });
        this.controlsContainer.appendChild(sortBtn);

        if (internal) {
            this.playBtn = document.createElement("button");
            this.playBtn.className   = "rb-btn";
            this.playBtn.textContent = "▶";
            this.playBtn.addEventListener("click", () => this.togglePlay());
            this.controlsContainer.appendChild(this.playBtn);

            this.slider          = document.createElement("input");
            this.slider.type     = "range";
            this.slider.min      = "0";
            this.slider.max      = String(Math.max(0, this.frames.length - 1));
            this.slider.value    = "0";
            this.slider.className = "rb-slider";
            this.slider.addEventListener("input", () => {
                this.stopPlay();
                this.frameIndex = parseInt(this.slider!.value);
                this.renderFrame(this.frames[this.frameIndex], 300);
                this.syncControls();
            });
            this.controlsContainer.appendChild(this.slider);

            this.yearLabel           = document.createElement("span");
            this.yearLabel.className = "rb-year-label";
            this.controlsContainer.appendChild(this.yearLabel);
        } else {
            const lbl       = document.createElement("span");
            lbl.className   = "rb-timeline-label";
            lbl.textContent = "← Contrôlé par Timeline";
            this.controlsContainer.appendChild(lbl);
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
        if (this.slider)    this.slider.value       = String(this.frameIndex);
        if (this.yearLabel) this.yearLabel.textContent = this.frames[this.frameIndex]?.year ?? "";
    }

    public getFormattingModel(): powerbi.visuals.FormattingModel {
        return { cards: [] };
    }
}
