"use strict";

import * as d3 from "d3";
import powerbi from "powerbi-visuals-api";
import { BarData, MultiBarData, MeasureValue } from "../components/RacingBarChart";

export interface YearSnapshot {
    year: number;
    measures: { [measureName: string]: BarData[] };
}

function validCategory(s: string): boolean {
    return !!s && s !== "null" && s !== "undefined";
}

export function parseRacingBarData(
    dataView: powerbi.DataView,
    colorMap: Map<string, string>
): { snapshots: YearSnapshot[]; measureNames: string[] } {
    const table = dataView.table;
    const columns = table.columns;
    const rows = table.rows;

    const categoryIndex = columns.findIndex(c => c.roles["category"]);
    const yearIndex = columns.findIndex(c => c.roles["year"]);
    const measureCols = columns
        .map((c, i) => ({ col: c, i }))
        .filter(({ col }) => col.type?.numeric && !col.roles["year"] && !col.roles["category"]);

    const measureNames = measureCols.map(({ col }) => col.displayName);

    // Build color map — skip null/undefined category values
    const categories = [...new Set(
        rows.map(r => String(r[categoryIndex])).filter(validCategory)
    )];
    const palette = d3.schemeTableau10.concat(d3.schemePastel1);
    categories.forEach((cat, i) => {
        if (!colorMap.has(cat)) colorMap.set(cat, palette[i % palette.length]);
    });

    if (yearIndex < 0) {
        const byCategory = new Map<string, Map<string, number>>();
        rows.forEach(row => {
            const category = String(row[categoryIndex]);
            if (!validCategory(category)) return;
            if (!byCategory.has(category)) byCategory.set(category, new Map());
            measureCols.forEach(({ col, i }) => {
                const v = Number(row[i]);
                if (!isNaN(v)) byCategory.get(category).set(col.displayName, v);
            });
        });

        return {
            measureNames,
            snapshots: [{
                year: 0,
                measures: Object.fromEntries(
                    measureNames.map(name => [
                        name,
                        Array.from(byCategory.entries())
                            .map(([cat, vals]) => ({
                                category: cat,
                                value: vals.get(name) ?? 0,
                                color: colorMap.get(cat) ?? "#ccc"
                            }))
                            .sort((a, b) => b.value - a.value)
                        // No topN slice here — applied at frame build time
                    ])
                )
            }]
        };
    }

    const byYear = new Map<number, Map<string, Map<string, number>>>();
    rows.forEach(row => {
        const year = Number(row[yearIndex]);
        const category = String(row[categoryIndex]);
        if (isNaN(year) || !validCategory(category)) return;
        if (!byYear.has(year)) byYear.set(year, new Map());
        const yearMap = byYear.get(year);
        if (!yearMap.has(category)) yearMap.set(category, new Map());
        measureCols.forEach(({ col, i }) => {
            const v = Number(row[i]);
            if (!isNaN(v)) yearMap.get(category).set(col.displayName, v);
        });
    });

    const snapshots = Array.from(byYear.entries())
        .sort((a, b) => a[0] - b[0])
        .map(([year, yearMap]) => ({
            year,
            measures: Object.fromEntries(
                measureNames.map(name => [
                    name,
                    Array.from(yearMap.entries())
                        .map(([cat, vals]) => ({
                            category: cat,
                            value: vals.get(name) ?? 0,
                            color: colorMap.get(cat) ?? "#ccc"
                        }))
                        .sort((a, b) => b.value - a.value)
                    // No topN slice — applied at frame build time
                ])
            )
        }));

    return { snapshots, measureNames };
}

export function computeGlobalMaxes(
    snapshots: YearSnapshot[],
    measureNames: string[]
): Record<string, number> {
    const maxes: Record<string, number> = {};
    measureNames.forEach(n => { maxes[n] = 1; });
    snapshots.forEach(s => {
        measureNames.forEach(n => {
            (s.measures[n] ?? []).forEach(d => {
                if (d.value > maxes[n]) maxes[n] = d.value;
            });
        });
    });
    return maxes;
}

function snapshotToValues(
    snap: YearSnapshot,
    measureNames: string[]
): Record<string, Record<string, number>> {
    const result: Record<string, Record<string, number>> = {};
    measureNames.forEach(name => {
        (snap.measures[name] ?? []).forEach(d => {
            if (!validCategory(d.category)) return;
            if (!result[d.category]) result[d.category] = {};
            result[d.category][name] = d.value;
        });
    });
    return result;
}

function valuesToMultiBar(
    values: Record<string, Record<string, number>>,
    colorMap: Map<string, string>,
    measureNames: string[],
    globalMaxes: Record<string, number>,
    topN: number
): MultiBarData[] {
    // The dominant indicator (largest max) sets the shared x-axis scale
    const sharedMax = Math.max(1, ...Object.values(globalMaxes));

    return Object.entries(values)
        .filter(([cat]) => validCategory(cat))
        .map(([cat, vals]) => {
            const measures: MeasureValue[] = measureNames.map(name => ({
                name,
                value: vals[name] ?? 0,
                // All bars normalized against the same sharedMax
                pct: (vals[name] ?? 0) / sharedMax
            }));
            const sortScore = measures.reduce((s, m) => s + m.pct, 0) / measures.length;
            return {
                category: cat,
                categoryColor: colorMap.get(cat) ?? "#ccc",
                measures,
                sortScore
            };
        })
        .sort((a, b) => b.sortScore - a.sortScore)
        .slice(0, topN);
}

export function buildAllMultiFrames(
    snapshots: YearSnapshot[],
    measureNames: string[],
    framesPerYear: number,
    topN: number,
    globalMaxes: Record<string, number>,
    colorMap: Map<string, string>
): MultiBarData[][] {
    if (snapshots.length === 0) return [];
    const allCats = [...colorMap.keys()].filter(validCategory);
    const frames: MultiBarData[][] = [];

    for (let i = 0; i < snapshots.length - 1; i++) {
        const curVals = snapshotToValues(snapshots[i], measureNames);
        const nxtVals = snapshotToValues(snapshots[i + 1], measureNames);

        for (let f = 0; f < framesPerYear; f++) {
            const t = f / framesPerYear;
            const interp: Record<string, Record<string, number>> = {};
            allCats.forEach(cat => {
                interp[cat] = {};
                measureNames.forEach(name => {
                    const c = curVals[cat]?.[name] ?? 0;
                    const n = nxtVals[cat]?.[name] ?? 0;
                    interp[cat][name] = c + (n - c) * t;
                });
            });
            frames.push(valuesToMultiBar(interp, colorMap, measureNames, globalMaxes, topN));
        }
    }

    // Static frame for the last snapshot
    const lastVals = snapshotToValues(snapshots[snapshots.length - 1], measureNames);
    const last: Record<string, Record<string, number>> = {};
    allCats.forEach(cat => {
        last[cat] = {};
        measureNames.forEach(name => { last[cat][name] = lastVals[cat]?.[name] ?? 0; });
    });
    frames.push(valuesToMultiBar(last, colorMap, measureNames, globalMaxes, topN));

    return frames;
}

export function interpolateMultiFrames(
    prevValues: Record<string, Record<string, number>>,
    currentSnap: YearSnapshot,
    measureNames: string[],
    framesCount: number,
    topN: number,
    globalMaxes: Record<string, number>,
    colorMap: Map<string, string>
): MultiBarData[][] {
    const allCats = [...colorMap.keys()].filter(validCategory);
    const nxtVals = snapshotToValues(currentSnap, measureNames);
    const frames: MultiBarData[][] = [];

    for (let f = 0; f <= framesCount; f++) {
        const t = f / framesCount;
        const interp: Record<string, Record<string, number>> = {};
        allCats.forEach(cat => {
            interp[cat] = {};
            measureNames.forEach(name => {
                const c = prevValues[cat]?.[name] ?? 0;
                const n = nxtVals[cat]?.[name] ?? 0;
                interp[cat][name] = c + (n - c) * t;
            });
        });
        frames.push(valuesToMultiBar(interp, colorMap, measureNames, globalMaxes, topN));
    }

    return frames;
}
