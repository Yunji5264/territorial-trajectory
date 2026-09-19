"use strict";

import { formattingSettings } from "powerbi-visuals-utils-formattingmodel";

class KpiLabelSettings extends formattingSettings.SimpleCard {
    label1 = new formattingSettings.TextInput({
        name: "label1",
        displayName: "Libellé KPI 1",
        placeholder: "Nom affiché",
        value: ""
    });
 

    name = "kpiLabels";
    displayName = "Libellés personnalisés";
    slices = [this.label1];
}

export class VisualFormattingSettingsModel extends formattingSettings.Model {
    kpiLabels = new KpiLabelSettings();
    cards = [this.kpiLabels];
}