"use strict";

import powerbi from "powerbi-visuals-api";
import "./../style/visual.less";

import VisualConstructorOptions = powerbi.extensibility.visual.VisualConstructorOptions;
import VisualUpdateOptions = powerbi.extensibility.visual.VisualUpdateOptions;
import IVisual = powerbi.extensibility.visual.IVisual;
import { FormattingSettingsService } from "powerbi-visuals-utils-formattingmodel";
import { VisualFormattingSettingsModel } from "./settings";

import { KpiCards } from "./components/KpiCards";
import { parseDataView } from "./models/dataParser";

export class Visual implements IVisual {
    private kpiCards: KpiCards;
    private formattingSettings: VisualFormattingSettingsModel = new VisualFormattingSettingsModel();
    private formattingSettingsService: FormattingSettingsService;

    constructor(options: VisualConstructorOptions) {
        this.formattingSettingsService = new FormattingSettingsService();
        const root = options.element;
        root.style.fontFamily = "Segoe UI, sans-serif";

        const kpiContainer = document.createElement("div");
        kpiContainer.className = "kpi-container";
        root.appendChild(kpiContainer);

        this.kpiCards = new KpiCards(kpiContainer);
    }

    public update(options: VisualUpdateOptions) {
        const metrics = parseDataView(options.dataViews?.[0]);

        this.formattingSettings = this.formattingSettingsService
            .populateFormattingSettingsModel(
                VisualFormattingSettingsModel,
                options.dataViews[0]
            );

        // La comparaison "vs année précédente" arrive déjà calculée dans
        // chaque KpiMetric.previousValue (mesure DAX DATEADD/SAMEPERIODLASTYEAR) —
        // aucun historique à conserver côté visuel, contrairement à l'ancienne
        // approche qui essayait de la reconstruire à partir d'update() successifs.
        const customLabels = [
            this.formattingSettings.kpiLabels.label1.value
        ];
        this.kpiCards.render(metrics, customLabels);
    }

    public getFormattingModel(): powerbi.visuals.FormattingModel {
        return this.formattingSettingsService.buildFormattingModel(this.formattingSettings);
    }
}
