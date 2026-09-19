"use strict";

import powerbi from "powerbi-visuals-api";
import DataView = powerbi.DataView;

export interface BarData {
    category: string;
    value: number;
    color: string;
}

export interface AnimationFrame {
    bars: BarData[];     // top N bars shown in chart
    allBars: BarData[];  // all bars sorted by value (for rank lookup)
    year: string;
}

export interface YearSnapshot {
    year: string;
    data: Map<string, number>;
}

export interface ParsedData {
    snapshots: YearSnapshot[];
    measureName: string;
    maxValue: number;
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

export function parseRacingBarData(dataView: DataView): ParsedData {
    let measureName = "Valeur";
    let maxValue = 0;
    const snapshots: YearSnapshot[] = [];

    const matrix = dataView?.matrix;
    if (!matrix) return { snapshots, measureName, maxValue };

    measureName = matrix.valueSources?.[0]?.displayName ?? "Valeur";
    const rootChildren = matrix.rows?.root?.children ?? [];
    if (rootChildren.length === 0) return { snapshots, measureName, maxValue };

    const firstChild = rootChildren[0];
    // Two levels when year is mapped: year nodes have children (categories)
    // One level when only category mapped: root children are categories with values
    const hasTwoLevels = (firstChild.children?.length ?? 0) > 0;

    if (hasTwoLevels) {
        for (const yearNode of rootChildren) {
            const data = new Map<string, number>();
            for (const catNode of yearNode.children ?? []) {
                if (catNode.isSubtotal || catNode.value == null) continue;
                const cat = String(catNode.value);
                const raw = catNode.values?.[0]?.value;
                const num = typeof raw === "number" ? raw : 0;
                data.set(cat, num);
                if (num > maxValue) maxValue = num;
            }
            snapshots.push({ year: String(yearNode.value ?? ""), data });
        }
    } else {
        const data = new Map<string, number>();
        for (const catNode of rootChildren) {
            if (catNode.isSubtotal || catNode.value == null) continue;
            const cat = String(catNode.value);
            const raw = catNode.values?.[0]?.value;
            const num = typeof raw === "number" ? raw : 0;
            data.set(cat, num);
            if (num > maxValue) maxValue = num;
        }
        snapshots.push({ year: "", data });
    }

    snapshots.sort((a, b) => {
        const na = parseFloat(a.year), nb = parseFloat(b.year);
        return isNaN(na) || isNaN(nb) ? a.year.localeCompare(b.year) : na - nb;
    });

    return { snapshots, measureName, maxValue };
}

function snapshotToBars(
    data: Map<string, number>,
    colorMap: Map<string, string>,
    topN: number
): { topBars: BarData[]; allBars: BarData[] } {
    const allBars: BarData[] = [];
    for (const [cat, val] of data) {
        allBars.push({ category: cat, value: val, color: assignColor(cat, colorMap) });
    }
    allBars.sort((a, b) => b.value - a.value);
    return { topBars: allBars.slice(0, topN), allBars };
}

export function dataToFrame(
    data: Map<string, number>,
    colorMap: Map<string, string>,
    topN: number,
    year = ""
): AnimationFrame {
    const { topBars, allBars } = snapshotToBars(data, colorMap, topN);
    return { bars: topBars, allBars, year };
}

export function buildAllFrames(
    snapshots: YearSnapshot[],
    colorMap: Map<string, string>,
    topN: number,
    steps = 20
): AnimationFrame[] {
    if (snapshots.length === 0) return [];
    if (snapshots.length === 1) {
        return [dataToFrame(snapshots[0].data, colorMap, topN, snapshots[0].year)];
    }

    const frames: AnimationFrame[] = [];
    frames.push(dataToFrame(snapshots[0].data, colorMap, topN, snapshots[0].year));

    for (let i = 0; i < snapshots.length - 1; i++) {
        const from = snapshots[i].data;
        const to = snapshots[i + 1].data;
        const toYear = snapshots[i + 1].year;
        const allKeys = new Set([...from.keys(), ...to.keys()]);

        for (let f = 1; f <= steps; f++) {
            const t = f / steps;
            const interp = new Map<string, number>();
            for (const k of allKeys) {
                interp.set(k, (from.get(k) ?? 0) * (1 - t) + (to.get(k) ?? 0) * t);
            }
            frames.push(dataToFrame(interp, colorMap, topN, toYear));
        }
    }
    return frames;
}

// Rounds value up to the nearest multiple of 5 at its scale (e.g. 12300 → 15000, 16000 → 20000).
export function ceilToNice5(value: number): number {
    if (value <= 0) return 5;
    const exp = Math.floor(Math.log10(value));
    const step = 5 * Math.pow(10, exp - 1);
    return Math.ceil(value / step) * step;
}

export function interpolateToFrames(
    prevData: Map<string, number>,
    nextData: Map<string, number>,
    colorMap: Map<string, string>,
    topN: number,
    year: string,
    steps = 20
): AnimationFrame[] {
    const allKeys = new Set([...prevData.keys(), ...nextData.keys()]);
    return Array.from({ length: steps }, (_, i) => {
        const t = (i + 1) / steps;
        const interp = new Map<string, number>();
        for (const k of allKeys) {
            interp.set(k, (prevData.get(k) ?? 0) * (1 - t) + (nextData.get(k) ?? 0) * t);
        }
        return dataToFrame(interp, colorMap, topN, year);
    });
}

// ── 以下为新增内容：支持 categorical dataView + 高亮 ─────────────────────

// 从 categorical dataView 解析数据（替代 parseRacingBarData）
// role name 用 "category" 而不是 "region"，与 capabilities.json 对应
export function parseRacingBarDataCategorical(dataView: DataView): ParsedData {
    let measureName = "Valeur";
    let maxValue = 0;
    const snapshots: YearSnapshot[] = [];

    const categorical = dataView?.categorical;
    if (!categorical) return { snapshots, measureName, maxValue };

    const cats       = categorical.categories ?? [];
    const categoryCat = cats.find(c => c.source.roles?.["category"]);
    const yearCat     = cats.find(c => c.source.roles?.["year"]);
    const valSeries   = categorical.values?.[0];

    if (!valSeries) return { snapshots, measureName, maxValue };
    measureName = valSeries.source.displayName ?? "Valeur";

    const categories = categoryCat?.values ?? [];
    const years      = yearCat?.values     ?? [];
    const values     = valSeries.values    ?? [];

    const snapshotMap = new Map<string, Map<string, number>>();

    for (let i = 0; i < values.length; i++) {
        if (categories[i] == null) continue;              // skip blank/unmatched categories
        const category = String(categories[i]);
        const year     = String(years[i]      ?? "");
        const num      = typeof values[i] === "number" ? (values[i] as number) : 0;

        if (!snapshotMap.has(year)) snapshotMap.set(year, new Map());
        snapshotMap.get(year)!.set(category, num);
        if (num > maxValue) maxValue = num;
    }

    for (const [year, data] of snapshotMap) {
        snapshots.push({ year, data });
    }

    snapshots.sort((a, b) => {
        const na = parseFloat(a.year), nb = parseFloat(b.year);
        return isNaN(na) || isNaN(nb) ? a.year.localeCompare(b.year) : na - nb;
    });

    return { snapshots, measureName, maxValue };
}

// 从 categorical dataView 提取高亮地区集合
// 返回 null = 无选择（全部正常显示）
// 返回 Set  = 被高亮的地区名称集合
export function parseHighlightedRegions(dataView: DataView): Set<string> | null {
    const categorical = dataView?.categorical;
    const valSeries   = categorical?.values?.[0];
    const highlights  = valSeries?.highlights;
    if (!highlights) return null;

    const cats        = categorical!.categories ?? [];
    const categoryCat = cats.find(c => c.source.roles?.["category"]);
    const categories  = categoryCat?.values ?? [];

    const highlighted = new Set<string>();
    for (let i = 0; i < highlights.length; i++) {
        if (highlights[i] != null) {
            highlighted.add(String(categories[i] ?? ""));
        }
    }
    return highlighted;
}