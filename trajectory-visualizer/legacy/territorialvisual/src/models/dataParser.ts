"use strict";

import powerbi from "powerbi-visuals-api";

export interface KpiMetric {
    label: string;
    value: number;
    // Valeur de l'année précédente, déjà calculée côté modèle (mesure DAX
    // avec DATEADD/SAMEPERIODLASTYEAR) — absente si pas de mesure appairée.
    previousValue?: number;
    isPercentage?: boolean;
}

const isPercentageCol = (col: powerbi.DataViewMetadataColumn) => {
    // Priorité au format réel défini dans Power BI (ex: "0.00%") — plus
    // fiable que le nom, qui peut ne pas contenir de mot-clé évocateur.
    if (col.format?.includes("%")) return true;
    const name = col.displayName.toLowerCase();
    return name.includes("%") ||
        name.includes("ratio") ||
        name.includes("rate") ||
        name.includes("growth") ||
        name.includes("yoy") ||
        name.includes("taux");
};

export function parseDataView(dataView: powerbi.DataView): KpiMetric[] {
    if (!dataView?.table) return [];

    const { columns, rows } = dataView.table;

    const valueCols = columns
        .map((col, i) => ({ col, i }))
        .filter(({ col }) => col.roles?.["values"]);

    const previousValueCols = columns
        .map((col, i) => ({ col, i }))
        .filter(({ col }) => col.roles?.["previousValues"]);

    // Moyenne des valeurs d'une colonne sur toutes les lignes retournées
    // (normalement une seule ligne, la mesure étant déjà agrégée — mais on
    // reste robuste si le modèle en renvoie plusieurs).
    const average = (colIndex: number): number | undefined => {
        let sum = 0, count = 0;
        rows.forEach(row => {
            const v = Number(row[colIndex]);
            if (!isNaN(v)) { sum += v; count++; }
        });
        return count > 0 ? sum / count : undefined;
    };

    // Appairage par position : la Nème mesure de "Valeurs KPI" correspond à
    // la Nème mesure de "Valeurs KPI (année précédente)".
    return valueCols.map(({ col, i }, idx) => {
        const previousCol = previousValueCols[idx];
        return {
            label: col.displayName,
            value: average(i) ?? 0,
            previousValue: previousCol ? average(previousCol.i) : undefined,
            isPercentage: isPercentageCol(col)
        };
    });
}
