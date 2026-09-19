"use strict";

import powerbi from "powerbi-visuals-api";
import "./../style/visual.less";

import VisualConstructorOptions = powerbi.extensibility.visual.VisualConstructorOptions;
import VisualUpdateOptions      = powerbi.extensibility.visual.VisualUpdateOptions;
import IVisual                  = powerbi.extensibility.visual.IVisual;
import IVisualHost              = powerbi.extensibility.visual.IVisualHost;
import ISelectionManager        = powerbi.extensibility.ISelectionManager;
import ISelectionId             = powerbi.extensibility.ISelectionId;

import { FranceMap }    from "./components/FranceMap";
import { parseDataView } from "./models/mapParser";

export class Visual implements IVisual {
    private host:             IVisualHost;
    private target:           HTMLElement;
    private map:              FranceMap;
    private selectionManager: ISelectionManager;

    // geoCode (string) → SelectionId for the corresponding table row
    private selIdByCode = new Map<string, ISelectionId>();

    private width  = 400;
    private height = 300;

    constructor(options: VisualConstructorOptions) {
        this.host   = options.host;
        this.target = options.element;
        this.target.style.cssText = "position:relative;overflow:hidden;";

        this.selectionManager = this.host.createSelectionManager();

        this.map = new FranceMap(         
            this.target,
            (codes) => this.applySelection(codes),
            ()      => this.clearSelection()
        );
    }

    public update(options: VisualUpdateOptions): void {
        const vp = options.viewport;
        if (vp) {
            this.width  = Math.max(1, vp.width);
            this.height = Math.max(1, vp.height);
            this.target.style.width  = `${this.width}px`;
            this.target.style.height = `${this.height}px`;
        }

        // Build selectionId map (geoCode → row-level SelectionId)
        this.selIdByCode.clear();
        const dv    = options.dataViews?.[0];
        const table = dv?.table;
        if (table) {
            const codeIdx = table.columns.findIndex(c => c.roles?.["geoCode"]);
            table.rows.forEach((row, i) => {
                const code = codeIdx >= 0 ? String(row[codeIdx] ?? "") : "";
                if (code) {
                    this.selIdByCode.set(
                        code,
                        this.host.createSelectionIdBuilder()
                            .withTable(table, i)
                            .createSelectionId()
                    );
                }
            });
        }

        const parsed = parseDataView(dv);
        this.map.render(parsed, this.width, this.height);
    }

    // Called by FranceMap when user confirms a selection (1 or N regions)
    private applySelection(codes: string[]): void {
        const ids = codes
            .map(c  => this.selIdByCode.get(c))
            .filter((id): id is ISelectionId => !!id);

        if (ids.length > 0) {
            // Cross-highlight: other visuals show ALL data
            // but indicate the selected items' rank / value
            this.selectionManager.select(ids, false);
        }
        // If no SelectionIds (data not connected), the visual
        // still shows the local highlight — no crash.
    }

    // Called by FranceMap when user clicks "Effacer" or toggles off
    private clearSelection(): void {
        this.selectionManager.clear();
    }

    public getFormattingModel(): powerbi.visuals.FormattingModel {
        return { cards: [] };
    }
}
