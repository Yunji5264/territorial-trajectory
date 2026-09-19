"use strict";

import powerbi from "powerbi-visuals-api";
import { BasicFilter, IBasicFilter, IFilterColumnTarget } from "powerbi-models";
import "./../style/visual.less";

import VisualConstructorOptions = powerbi.extensibility.visual.VisualConstructorOptions;
import VisualUpdateOptions = powerbi.extensibility.visual.VisualUpdateOptions;
import IVisual = powerbi.extensibility.visual.IVisual;
import FilterAction = powerbi.FilterAction;

import { Timeline } from "./components/Timeline";

export class Visual implements IVisual {
    private host: powerbi.extensibility.visual.IVisualHost;
    private timeline: Timeline;
    private years: number[] = [];
    private selectedYear: number | null = null;
    private isFiltering: boolean = false;
    private filterTarget: { table: string; column: string } = { table: "year", column: "year" };

    constructor(options: VisualConstructorOptions) {
        this.host = options.host;

        const root = options.element;
        root.style.fontFamily = "Segoe UI, sans-serif";

        const tlContainer = document.createElement("div");
        tlContainer.className = "tl-container";
        root.appendChild(tlContainer);

        this.timeline = new Timeline(tlContainer);
    }

    public update(options: VisualUpdateOptions) {
        if (this.isFiltering) return;

        const dataView = options.dataViews?.[0];
        if (!dataView?.table) return;

        const table = dataView.table;
        const yearColIndex = table.columns.findIndex(c =>
            c.roles?.["year"] ||
            c.displayName.toLowerCase().includes("year") ||
            c.displayName.toLowerCase().includes("année")
        );

        if (yearColIndex < 0) return;

        // Derive the actual table/column target from the bound column's queryName
        // queryName format: "TableName.ColumnName"
        const yearCol = table.columns[yearColIndex];
        const qn = yearCol.queryName ?? "";
        const dot = qn.indexOf(".");
        if (dot > 0) {
            this.filterTarget = {
                table: qn.substring(0, dot),
                column: qn.substring(dot + 1)
            };
        }

        const yearSet = new Set<number>();
        table.rows.forEach(row => {
            const y = Number(row[yearColIndex]);
            if (!isNaN(y)) yearSet.add(y);
        });

        this.years = Array.from(yearSet).sort((a, b) => a - b);

        // Si un filtre correspondant à notre champ est déjà appliqué (ex. via
        // "Synchroniser les segments" depuis une autre page), on adopte cette
        // année pour que le slider reflète la même sélection partout.
        const syncedYear = this.readSelectedYear(options.jsonFilters);

        if (syncedYear !== null && this.years.includes(syncedYear)) {
            this.selectedYear = syncedYear;
        } else if (this.selectedYear === null || !this.years.includes(this.selectedYear)) {
            this.selectedYear = this.years[this.years.length - 1] ?? null;
        }

        this.timeline.render({
            years: this.years,
            selectedYear: this.selectedYear,
            onYearClick: (year) => {
                this.selectedYear = year;
                this.applyYearFilter(year);
            }
        });
    }

    // Cherche, parmi les filtres actuellement appliqués, celui qui cible le
    // même champ que ce visuel (posé par lui-même sur une autre page, via un
    // groupe de segments synchronisés) et renvoie l'année sélectionnée.
    private readSelectedYear(jsonFilters: powerbi.IFilter[] | undefined): number | null {
        if (!jsonFilters) return null;

        for (const raw of jsonFilters) {
            const f = raw as IBasicFilter;
            const target = f.target as IFilterColumnTarget | undefined;
            if (!target || !Array.isArray(f.values) || f.values.length === 0) continue;
            if (target.table !== this.filterTarget.table || target.column !== this.filterTarget.column) continue;

            const y = Number(f.values[0]);
            if (!isNaN(y)) return y;
        }
        return null;
    }

    private applyYearFilter(year: number) {
        this.isFiltering = true;

        const filter = new BasicFilter(this.filterTarget, "In", [year]);

        this.host.applyJsonFilter(
            filter,
            "general",
            "filter",
            FilterAction.merge
        );

        setTimeout(() => { this.isFiltering = false; }, 300);
    }

    public getFormattingModel(): powerbi.visuals.FormattingModel {
        return { cards: [] };
    }
}