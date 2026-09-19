"use strict";

import powerbi from "powerbi-visuals-api";
import DataView = powerbi.DataView;

export interface AnneauSlice {
    category: string;
    value: number;
    color: string;
}

export interface AnneauFrame {
    slices: AnneauSlice[];
    year: string;
}

export interface YearSnapshot {
    year: string;
    data: Map<string, number>;
}

export interface ParsedData {
    snapshots: YearSnapshot[];
    measureName: string;
}

const COLOR_PALETTE = [
    "#4e79a7", "#f28e2b", "#e15759", "#76b7b2", "#59a14f",
    "#edc948", "#b07aa1", "#ff9da7", "#9c755f", "#bab0ac",
    "#86bcb6", "#ff9e4a", "#d4a6c8", "#67bf5c", "#ed665d",
    "#cdcc5d", "#a2a2a2", "#6b6ecf", "#b5cf6b", "#cedb9c"
];

export function assignColor(category: string, colorMap: Map<string, string>): string {
    if (!colorMap.has(category)) {
        colorMap.set(category, COLOR_PALETTE[colorMap.size % COLOR_PALETTE.length]);
    }
    return colorMap.get(category)!;
}

export function parseAnneauData(dataView: DataView): ParsedData {
    const snapshots: YearSnapshot[] = [];
    let measureName = "Valeur";

    const matrix = dataView?.matrix;
    if (!matrix) return { snapshots, measureName };

    measureName = matrix.valueSources?.[0]?.displayName ?? "Valeur";
    const rootChildren = matrix.rows?.root?.children ?? [];
    if (rootChildren.length === 0) return { snapshots, measureName };

    const hasTwoLevels = (rootChildren[0].children?.length ?? 0) > 0;

    if (hasTwoLevels) {
        for (const yearNode of rootChildren) {
            const data = new Map<string, number>();
            for (const catNode of yearNode.children ?? []) {
                const cat = String(catNode.value ?? "");
                const raw = catNode.values?.[0]?.value;
                const num = typeof raw === "number" ? Math.max(0, raw) : 0;
                data.set(cat, num);
            }
            snapshots.push({ year: String(yearNode.value ?? ""), data });
        }
    } else {
        const data = new Map<string, number>();
        for (const catNode of rootChildren) {
            const cat = String(catNode.value ?? "");
            const raw = catNode.values?.[0]?.value;
            const num = typeof raw === "number" ? Math.max(0, raw) : 0;
            data.set(cat, num);
        }
        snapshots.push({ year: "", data });
    }

    snapshots.sort((a, b) => {
        const na = parseFloat(a.year), nb = parseFloat(b.year);
        return isNaN(na) || isNaN(nb) ? a.year.localeCompare(b.year) : na - nb;
    });

    return { snapshots, measureName };
}

function snapshotToFrame(
    data: Map<string, number>,
    colorMap: Map<string, string>,
    year: string,
    topN = Infinity
): AnneauFrame {
    const slices: AnneauSlice[] = [];
    for (const [cat, val] of data) {
        slices.push({ category: cat, value: Math.max(0, val), color: assignColor(cat, colorMap) });
    }
    slices.sort((a, b) => b.value - a.value);

    // Tous mode or fewer categories than limit → show all individually
    if (!isFinite(topN) || slices.length <= topN) {
        return { slices, year };
    }

    // Top N keep their colors; the rest are aggregated into one gray slice
    const topSlices = slices.slice(0, topN);
    const othersValue = slices.slice(topN).reduce((sum, s) => sum + s.value, 0);
    if (othersValue > 0) {
        topSlices.push({ category: "Autres", value: othersValue, color: "#e8e8e8" });
    }
    return { slices: topSlices, year };
}

/** Build a single frame from a raw data map — used for external-mode TopN re-renders. */
export function dataToFrame(
    data: Map<string, number>,
    colorMap: Map<string, string>,
    year: string,
    topN = Infinity
): AnneauFrame {
    return snapshotToFrame(data, colorMap, year, topN);
}

export function buildAllFrames(
    snapshots: YearSnapshot[],
    colorMap: Map<string, string>,
    steps = 30,
    topN = Infinity
): AnneauFrame[] {
    if (snapshots.length === 0) return [];
    if (snapshots.length === 1) {
        return [snapshotToFrame(snapshots[0].data, colorMap, snapshots[0].year, topN)];
    }

    // Collect all categories across all snapshots for continuous interpolation
    const allKeys = new Set<string>();
    snapshots.forEach(s => s.data.forEach((_, k) => allKeys.add(k)));

    const frames: AnneauFrame[] = [];
    frames.push(snapshotToFrame(snapshots[0].data, colorMap, snapshots[0].year, topN));

    for (let i = 0; i < snapshots.length - 1; i++) {
        const from   = snapshots[i].data;
        const to     = snapshots[i + 1].data;
        const toYear = snapshots[i + 1].year;

        for (let f = 1; f <= steps; f++) {
            const t = f / steps;
            const interp = new Map<string, number>();
            for (const k of allKeys) {
                interp.set(k, (from.get(k) ?? 0) * (1 - t) + (to.get(k) ?? 0) * t);
            }
            frames.push(snapshotToFrame(interp, colorMap, toYear, topN));
        }
    }
    return frames;
}

export function interpolateToFrames(
    prevData: Map<string, number>,
    nextData: Map<string, number>,
    colorMap: Map<string, string>,
    year: string,
    steps = 30,
    topN = Infinity
): AnneauFrame[] {
    const allKeys = new Set([...prevData.keys(), ...nextData.keys()]);
    return Array.from({ length: steps }, (_, i) => {
        const t = (i + 1) / steps;
        const interp = new Map<string, number>();
        for (const k of allKeys) {
            interp.set(k, (prevData.get(k) ?? 0) * (1 - t) + (nextData.get(k) ?? 0) * t);
        }
        return snapshotToFrame(interp, colorMap, year, topN);
    });
}
