"use strict";

import powerbi from "powerbi-visuals-api";
import "./../style/visual.less";

import VisualConstructorOptions = powerbi.extensibility.visual.VisualConstructorOptions;
import VisualUpdateOptions = powerbi.extensibility.visual.VisualUpdateOptions;
import IVisual = powerbi.extensibility.visual.IVisual;

import { RacingBarChart, MultiBarData } from "./components/RacingBarChart";
import {
    parseRacingBarData,
    computeGlobalMaxes,
    buildAllMultiFrames,
    interpolateMultiFrames,
    YearSnapshot
} from "./models/racingBarParser";

export class Visual implements IVisual {
    private chart: RacingBarChart;
    private colorMap: Map<string, string> = new Map();
    private measureNames: string[] = [];
    private topN: number = 10;
    private allSnapshots: YearSnapshot[] = [];
    private currentYearIndex: number = 0;
    private externalMode: boolean = false;
    private globalMaxes: Record<string, number> = {};

    private frames: MultiBarData[][] = [];
    private currentFrame: number = 0;
    private frameTimer: number | null = null;
    private isPlaying: boolean = false;
    private prevValues: Record<string, Record<string, number>> = {};
    private currentData: MultiBarData[] = [];

    private readonly FRAMES_PER_YEAR = 20;
    private readonly FRAME_INTERVAL = 50;

    private controlsEl: HTMLElement;
    private svgContainer: HTMLElement;

    constructor(options: VisualConstructorOptions) {
        const root = options.element;
        root.style.fontFamily = "Segoe UI, sans-serif";
        root.style.display = "flex";
        root.style.flexDirection = "column";
        root.style.height = "100%";

        this.controlsEl = document.createElement("div");
        this.controlsEl.className = "rb-controls";
        root.appendChild(this.controlsEl);

        this.svgContainer = document.createElement("div");
        this.svgContainer.className = "rb-svg-container";
        root.appendChild(this.svgContainer);

        this.chart = new RacingBarChart(this.svgContainer, this.topN);
    }

    public update(options: VisualUpdateOptions) {
        const dataView = options.dataViews?.[0];
        if (!dataView?.table) return;

        const { snapshots, measureNames } = parseRacingBarData(
            dataView, this.colorMap
        );

        // Detect missing field mappings and show a specific message
        if (this.colorMap.size === 0) {
            this.chart.showHint("Ajoutez une colonne dans « Département / Région »");
            this.renderControls();
            return;
        }
        if (measureNames.length === 0) {
            this.chart.showHint("Glissez vos indicateurs dans le champ « Indicateurs »");
            this.renderControls();
            return;
        }
        if (snapshots.length === 0) {
            this.chart.showHint("Aucune donnée valide — vérifiez la colonne « Année »");
            this.renderControls();
            return;
        }

        this.allSnapshots = snapshots;
        this.measureNames = measureNames;
        this.globalMaxes = computeGlobalMaxes(snapshots, measureNames);
        this.externalMode = snapshots.length === 1;

        if (this.externalMode) {
            this.frames = interpolateMultiFrames(
                this.prevValues,
                snapshots[0],
                measureNames,
                this.FRAMES_PER_YEAR,
                this.topN,
                this.globalMaxes,
                this.colorMap
            );
            // Save current values for next externalMode transition
            measureNames.forEach(name => {
                (snapshots[0].measures[name] ?? []).forEach(d => {
                    if (!this.prevValues[d.category]) this.prevValues[d.category] = {};
                    this.prevValues[d.category][name] = d.value;
                });
            });
            this.currentData = this.frames[this.frames.length - 1] ?? [];
            this.stopPlay();
            this.playFrames();
        } else {
            if (this.currentYearIndex >= snapshots.length) this.currentYearIndex = 0;
            this.frames = buildAllMultiFrames(
                snapshots, measureNames, this.FRAMES_PER_YEAR,
                this.topN, this.globalMaxes, this.colorMap
            );
            this.currentData = this.frames[this.currentYearIndex * this.FRAMES_PER_YEAR] ?? [];
            this.chart.renderMulti(
                this.currentData,
                String(snapshots[this.currentYearIndex]?.year ?? ""),
                measureNames,
                this.globalMaxes
            );
        }

        this.renderControls();
    }

    private playFrames() {
        this.currentFrame = 0;
        if (this.frameTimer !== null) clearInterval(this.frameTimer);
        this.frameTimer = window.setInterval(() => {
            this.currentFrame++;
            if (this.currentFrame >= this.frames.length) {
                clearInterval(this.frameTimer);
                this.frameTimer = null;
                return;
            }
            this.chart.renderMulti(
                this.frames[this.currentFrame],
                "",
                this.measureNames,
                this.globalMaxes,
                this.FRAME_INTERVAL
            );
        }, this.FRAME_INTERVAL);
    }

    private togglePlay() {
        if (this.isPlaying) {
            this.stopPlay();
        } else {
            if (this.currentFrame >= this.frames.length - 1) {
                this.currentFrame = 0;
                this.currentYearIndex = 0;
            }
            this.isPlaying = true;
            this.frameTimer = window.setInterval(() => {
                this.currentFrame++;
                if (this.currentFrame >= this.frames.length) {
                    this.stopPlay();
                    return;
                }
                const yearIndex = Math.floor(this.currentFrame / this.FRAMES_PER_YEAR);
                this.currentYearIndex = Math.min(yearIndex, this.allSnapshots.length - 1);
                this.chart.renderMulti(
                    this.frames[this.currentFrame],
                    String(this.allSnapshots[this.currentYearIndex]?.year ?? ""),
                    this.measureNames,
                    this.globalMaxes,
                    this.FRAME_INTERVAL
                );
                this.updateYearLabel();
            }, this.FRAME_INTERVAL);
            this.renderControls();
        }
    }

    private stopPlay() {
        if (this.frameTimer !== null) {
            clearInterval(this.frameTimer);
            this.frameTimer = null;
        }
        this.isPlaying = false;
    }

    private updateYearLabel() {
        const el = this.controlsEl.querySelector<HTMLElement>(".rb-year-label");
        if (el) el.textContent = String(this.allSnapshots[this.currentYearIndex]?.year ?? "");
    }

    private renderControls() {
        while (this.controlsEl.firstChild) {
            this.controlsEl.removeChild(this.controlsEl.firstChild);
        }

        if (!this.externalMode) {
            const playBtn = document.createElement("button");
            playBtn.className = this.isPlaying ? "rb-btn rb-btn--active" : "rb-btn";
            playBtn.textContent = this.isPlaying ? "■ Pause" : "▶ Play";
            playBtn.onclick = () => this.togglePlay();

            const yearLabel = document.createElement("span");
            yearLabel.className = "rb-year-label";
            yearLabel.textContent = String(this.allSnapshots[this.currentYearIndex]?.year ?? "");

            const slider = document.createElement("input");
            slider.type = "range";
            slider.min = "0";
            slider.max = String(this.allSnapshots.length - 1);
            slider.value = String(this.currentYearIndex);
            slider.className = "rb-slider";
            slider.oninput = () => {
                if (this.isPlaying) this.stopPlay();
                this.currentYearIndex = Number(slider.value);
                this.currentFrame = this.currentYearIndex * this.FRAMES_PER_YEAR;
                yearLabel.textContent = String(this.allSnapshots[this.currentYearIndex].year);
                const frameData = this.frames[this.currentFrame] ?? [];
                this.chart.renderMulti(
                    frameData,
                    String(this.allSnapshots[this.currentYearIndex]?.year ?? ""),
                    this.measureNames,
                    this.globalMaxes
                );
            };

            this.controlsEl.appendChild(playBtn);
            this.controlsEl.appendChild(yearLabel);
            this.controlsEl.appendChild(slider);
        } else {
            const modeLabel = document.createElement("span");
            modeLabel.className = "rb-mode-label";
            modeLabel.textContent = "← Contrôlé par Timeline";
            this.controlsEl.appendChild(modeLabel);
        }

        const topNLabel = document.createElement("span");
        topNLabel.className = "rb-topn-label";
        topNLabel.textContent = "Top";

        const topNSelect = document.createElement("select");
        topNSelect.className = "rb-select";
        [5, 10, 15, 20].forEach(n => {
            const opt = document.createElement("option");
            opt.value = String(n);
            opt.textContent = String(n);
            opt.selected = n === this.topN;
            topNSelect.appendChild(opt);
        });
        topNSelect.onchange = () => {
            this.topN = Number(topNSelect.value);
            this.chart.setTopN(this.topN);
            this.stopPlay();
            this.frames = buildAllMultiFrames(
                this.allSnapshots, this.measureNames, this.FRAMES_PER_YEAR,
                this.topN, this.globalMaxes, this.colorMap
            );
            this.currentFrame = this.currentYearIndex * this.FRAMES_PER_YEAR;
            const frameData = this.frames[this.currentFrame] ?? [];
            this.chart.renderMulti(
                frameData,
                String(this.allSnapshots[this.currentYearIndex]?.year ?? ""),
                this.measureNames,
                this.globalMaxes
            );
        };

        this.controlsEl.appendChild(topNLabel);
        this.controlsEl.appendChild(topNSelect);
    }

    public getFormattingModel(): powerbi.visuals.FormattingModel {
        return { cards: [] };
    }
}
