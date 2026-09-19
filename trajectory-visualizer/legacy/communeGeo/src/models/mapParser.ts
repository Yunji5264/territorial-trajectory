"use strict";

import powerbi from "powerbi-visuals-api";

export interface RegionDatum {
    geoName: string;
    geoCode: string;
    value:   number;
    value2:  number;
}

export interface ParsedData {
    data:          RegionDatum[];
    maxValue:      number;
    maxLocation:   string;
    minValue:      number;
    minLocation:   string;
    hasIndicator:  boolean;
    measureName:   string;
    isPercentage:  boolean;
    maxValue2:     number;
    maxLocation2:  string;
    minValue2:     number;
    minLocation2:  string;
    hasIndicator2: boolean;
    measureName2:  string;
    isPercentage2: boolean;
}

// Priorité au format réel défini dans Power BI (ex: "0.00%") — plus fiable
// qu'une heuristique sur la plage de valeurs (une mesure en % peut dépasser
// 100%, ex. un taux de croissance).
function isPercentageColumn(col: powerbi.DataViewMetadataColumn): boolean {
    if (col.format?.includes("%")) return true;
    const name = (col.displayName ?? "").toLowerCase();
    return name.includes("%") ||
        name.includes("ratio") ||
        name.includes("rate") ||
        name.includes("growth") ||
        name.includes("taux");
}

export function normalize(s: string): string {
    return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

export function parseDataView(dv: powerbi.DataView | undefined): ParsedData {
    const empty: ParsedData = {
        data: [],
        maxValue: 0, maxLocation: "", minValue: 0, minLocation: "",
        hasIndicator: false, measureName: "Indicateur", isPercentage: false,
        maxValue2: 0, maxLocation2: "", minValue2: 0, minLocation2: "",
        hasIndicator2: false, measureName2: "Indicateur 2", isPercentage2: false,
    };
    if (!dv?.table?.rows?.length) return empty;

    const { columns, rows } = dv.table;

    const nameIdx   = columns.findIndex(c => c.roles?.["geoName"]);
    const codeIdx   = columns.findIndex(c => c.roles?.["geoCode"]);
    const valueIdx  = columns.findIndex(c => c.roles?.["indicator"]);
    const value2Idx = columns.findIndex(c => c.roles?.["indicator2"]);

    const hasIndicator  = valueIdx  >= 0;
    const hasIndicator2 = value2Idx >= 0;
    const measureName   = hasIndicator  ? (columns[valueIdx].displayName  ?? "Indicateur")   : "Indicateur";
    const measureName2  = hasIndicator2 ? (columns[value2Idx].displayName ?? "Indicateur 2") : "Indicateur 2";
    const isPercentage  = hasIndicator  && isPercentageColumn(columns[valueIdx]);
    const isPercentage2 = hasIndicator2 && isPercentageColumn(columns[value2Idx]);

    const data: RegionDatum[] = rows
        .map(row => ({
            geoName: nameIdx   >= 0 ? String(row[nameIdx]   ?? "") : "",
            geoCode: codeIdx   >= 0 ? String(row[codeIdx]   ?? "") : "",
            value:   valueIdx  >= 0 ? Number(row[valueIdx]  ?? 0)  : 0,
            value2:  value2Idx >= 0 ? Number(row[value2Idx] ?? 0)  : 0,
        }))
        .filter(d => d.geoName || d.geoCode);

    const label = (d: RegionDatum) => d.geoName || d.geoCode || "?";

    let maxValue = 0, maxLocation = "", minValue = 0, minLocation = "";
    if (hasIndicator && data.length > 0) {
        const maxD = data.reduce((a, b) => (b.value > a.value ? b : a));
        const minD = data.reduce((a, b) => (b.value < a.value ? b : a));
        maxValue = maxD.value; maxLocation = label(maxD);
        minValue = minD.value; minLocation = label(minD);
    }

    let maxValue2 = 0, maxLocation2 = "", minValue2 = 0, minLocation2 = "";
    if (hasIndicator2 && data.length > 0) {
        const maxD2 = data.reduce((a, b) => (b.value2 > a.value2 ? b : a));
        const minD2 = data.reduce((a, b) => (b.value2 < a.value2 ? b : a));
        maxValue2 = maxD2.value2; maxLocation2 = label(maxD2);
        minValue2 = minD2.value2; minLocation2 = label(minD2);
    }

    return {
        data,
        maxValue, maxLocation, minValue, minLocation,
        hasIndicator, measureName, isPercentage,
        maxValue2, maxLocation2, minValue2, minLocation2,
        hasIndicator2, measureName2, isPercentage2,
    };
}
