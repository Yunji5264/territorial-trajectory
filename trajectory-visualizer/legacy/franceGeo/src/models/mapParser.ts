"use strict";

import powerbi from "powerbi-visuals-api";

export interface RegionDatum {
    geoName: string;
    geoCode: string;
    value:   number;
}

export interface ParsedData {
    data:         RegionDatum[];
    totalSum:     number;
    maxValue:     number;
    hasIndicator: boolean;
    measureName:  string;
}

export function normalize(s: string): string {
    return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

export function parseDataView(dv: powerbi.DataView | undefined): ParsedData {
    const empty: ParsedData = {
        data: [], totalSum: 0, maxValue: 0, hasIndicator: false, measureName: "Indicateur",
    };
    if (!dv?.table?.rows?.length) return empty;

    const { columns, rows } = dv.table;

    const nameIdx  = columns.findIndex(c => c.roles?.["geoName"]);
    const codeIdx  = columns.findIndex(c => c.roles?.["geoCode"]);
    const valueIdx = columns.findIndex(c => c.roles?.["indicator"]);

    const hasIndicator = valueIdx >= 0;
    const measureName  = hasIndicator ? (columns[valueIdx].displayName ?? "Indicateur") : "Indicateur";

    const data: RegionDatum[] = rows
        .map(row => ({
            geoName: nameIdx  >= 0 ? String(row[nameIdx]  ?? "") : "",
            geoCode: codeIdx  >= 0 ? String(row[codeIdx]  ?? "") : "",
            value:   valueIdx >= 0 ? Number(row[valueIdx] ?? 0)  : 0,
        }))
        .filter(d => d.geoName || d.geoCode);

    const totalSum = hasIndicator ? data.reduce((s, d) => s + d.value, 0) : 0;
    const maxValue = hasIndicator ? data.reduce((m, d) => Math.max(m, d.value), 0) : 0;

    return { data, totalSum, maxValue, hasIndicator, measureName };
}
