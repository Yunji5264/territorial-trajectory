"use strict";

import powerbi from "powerbi-visuals-api";
import DataView = powerbi.DataView;

export interface DualBarData {
    category: string;
    value1: number | null;
    value2: number | null;
}

export interface DualFrame {
    bars: DualBarData[];     // top N visible in chart
    allBars: DualBarData[];  // all categories, for rank lookup in out-of-view panel
    year: string;
    trend?: Map<string, [number, number]>; // per-category [sign1, sign2]: 1=up, -1=down, 0=same
}

export interface DualSnapshot {
    year: string;
    /** category → [value1, value2], preserving dataView order */
    data: Map<string, [number, number]>;
    categories: string[];
}

export interface ParsedDualData {
    snapshots: DualSnapshot[];
    measure1Name: string;
    measure2Name: string;
    globalMax1: number;
    globalMax2: number;
}

/**
 * Round value up to the nearest "nice" boundary at its scale.
 * e.g. 12 300 → 15 000,  16 000 → 20 000,  450 → 500
 */
export function ceilToNice(value: number): number {
    if (value <= 0) return 1;
    const exp  = Math.floor(Math.log10(value));
    const step = 5 * Math.pow(10, exp - 1);
    return Math.ceil(value / step) * step;
}

export function parseDualBarData(dataView: DataView): ParsedDualData {
    let measure1Name = "Indicateur 1";
    let measure2Name = "Indicateur 2";
    let globalMax1 = 0;
    let globalMax2 = 0;
    const snapshots: DualSnapshot[] = [];

    const matrix = dataView?.matrix;
    if (!matrix) return { snapshots, measure1Name, measure2Name, globalMax1, globalMax2 };

    measure1Name = matrix.valueSources?.[0]?.displayName ?? "Indicateur 1";
    measure2Name = matrix.valueSources?.[1]?.displayName ?? "Indicateur 2";

    const rootChildren = matrix.rows?.root?.children ?? [];
    if (rootChildren.length === 0) return { snapshots, measure1Name, measure2Name, globalMax1, globalMax2 };

    const hasTwoLevels = (rootChildren[0].children?.length ?? 0) > 0;

    if (hasTwoLevels) {
        for (const yearNode of rootChildren) {
            const data = new Map<string, [number, number]>();
            const categories: string[] = [];
            for (const catNode of yearNode.children ?? []) {
                if (catNode.isSubtotal || catNode.value == null) continue;
                const cat = String(catNode.value);
                const v1 = typeof catNode.values?.[0]?.value === "number" ? (catNode.values[0].value as number) : 0;
                const v2 = typeof catNode.values?.[1]?.value === "number" ? (catNode.values[1].value as number) : 0;
                data.set(cat, [v1, v2]);
                categories.push(cat);
                if (v1 > globalMax1) globalMax1 = v1;
                if (v2 > globalMax2) globalMax2 = v2;
            }
            snapshots.push({ year: String(yearNode.value ?? ""), data, categories });
        }
    } else {
        const data = new Map<string, [number, number]>();
        const categories: string[] = [];
        for (const catNode of rootChildren) {
            if (catNode.isSubtotal || catNode.value == null) continue;
            const cat = String(catNode.value);
            const v1 = typeof catNode.values?.[0]?.value === "number" ? (catNode.values[0].value as number) : 0;
            const v2 = typeof catNode.values?.[1]?.value === "number" ? (catNode.values[1].value as number) : 0;
            data.set(cat, [v1, v2]);
            categories.push(cat);
            if (v1 > globalMax1) globalMax1 = v1;
            if (v2 > globalMax2) globalMax2 = v2;
        }
        snapshots.push({ year: "", data, categories });
    }

    snapshots.sort((a, b) => {
        const na = parseFloat(a.year), nb = parseFloat(b.year);
        return isNaN(na) || isNaN(nb) ? a.year.localeCompare(b.year) : na - nb;
    });

    return { snapshots, measure1Name, measure2Name, globalMax1, globalMax2 };
}

function snapshotToFrame(
    data: Map<string, [number, number]>,
    topCategories: string[],
    allCategories: string[],
    year: string,
    trend?: Map<string, [number, number]>
): DualFrame {
    const toBar = (cat: string): DualBarData => {
        const [v1, v2] = data.get(cat) ?? [0, 0];
        return { category: cat, value1: v1, value2: v2 };
    };
    return { bars: topCategories.map(toBar), allBars: allCategories.map(toBar), year, trend };
}

export function buildAllDualFrames(
    snapshots: DualSnapshot[],
    steps = 30,
    topN = Infinity
): DualFrame[] {
    if (snapshots.length === 0) return [];
    const allCategories = snapshots[0].categories;

    // Top N by peak value (max of v1, v2) across all snapshots — NOT by dataView order
    let topCategories: string[];
    if (topN >= allCategories.length) {
        topCategories = allCategories;
    } else {
        const peak = new Map<string, number>();
        for (const snap of snapshots) {
            for (const cat of allCategories) {
                const [v1, v2] = snap.data.get(cat) ?? [0, 0];
                peak.set(cat, Math.max(peak.get(cat) ?? 0, v1, v2));
            }
        }
        topCategories = [...allCategories]
            .sort((a, b) => (peak.get(b) ?? 0) - (peak.get(a) ?? 0))
            .slice(0, topN);
    }
    if (snapshots.length === 1) {
        return [snapshotToFrame(snapshots[0].data, topCategories, allCategories, snapshots[0].year)];
    }

    const frames: DualFrame[] = [];
    frames.push(snapshotToFrame(snapshots[0].data, topCategories, allCategories, snapshots[0].year));

    for (let i = 0; i < snapshots.length - 1; i++) {
        const from = snapshots[i].data;
        const to   = snapshots[i + 1].data;
        const toYear = snapshots[i + 1].year;

        const trend = new Map<string, [number, number]>();
        for (const cat of allCategories) {
            const [f1, f2] = from.get(cat) ?? [0, 0];
            const [t1, t2] = to.get(cat)   ?? [0, 0];
            trend.set(cat, [Math.sign(t1 - f1), Math.sign(t2 - f2)]);
        }

        for (let f = 1; f <= steps; f++) {
            const t = f / steps;
            const interp = new Map<string, [number, number]>();
            for (const cat of allCategories) {
                const [f1, f2] = from.get(cat) ?? [0, 0];
                const [t1, t2] = to.get(cat)   ?? [0, 0];
                interp.set(cat, [f1 * (1 - t) + t1 * t, f2 * (1 - t) + t2 * t]);
            }
            frames.push(snapshotToFrame(interp, topCategories, allCategories, toYear, trend));
        }
    }
    return frames;
}

export function interpolateDualFrames(
    prevData: Map<string, [number, number]>,
    nextData: Map<string, [number, number]>,
    categories: string[],
    year: string,
    steps = 30,
    topN = Infinity
): DualFrame[] {
    // Top N by peak value across the two adjacent snapshots
    let topCategories: string[];
    if (topN >= categories.length) {
        topCategories = categories;
    } else {
        topCategories = [...categories]
            .sort((a, b) => {
                const [pa1, pa2] = prevData.get(a) ?? [0, 0];
                const [na1, na2] = nextData.get(a) ?? [0, 0];
                const [pb1, pb2] = prevData.get(b) ?? [0, 0];
                const [nb1, nb2] = nextData.get(b) ?? [0, 0];
                return Math.max(pb1, pb2, nb1, nb2) - Math.max(pa1, pa2, na1, na2);
            })
            .slice(0, topN);
    }
    return Array.from({ length: steps }, (_, i) => {
        const t = (i + 1) / steps;
        const interp = new Map<string, [number, number]>();
        for (const cat of categories) {
            const [p1, p2] = prevData.get(cat) ?? [0, 0];
            const [n1, n2] = nextData.get(cat) ?? [0, 0];
            interp.set(cat, [p1 * (1 - t) + n1 * t, p2 * (1 - t) + n2 * t]);
        }
        return snapshotToFrame(interp, topCategories, categories, year);
    });
}

// ── 以下为新增内容：支持 categorical dataView + 高亮 ─────────────────────

// 从 categorical dataView 解析双指标数据
// measure1 = values[0]，measure2 = values[1]，与 capabilities.json 顺序对应
export function parseDualBarDataCategorical(dataView: DataView): ParsedDualData {
    let measure1Name = "Indicateur 1";
    let measure2Name = "Indicateur 2";
    let globalMax1 = 0;
    let globalMax2 = 0;
    const snapshots: DualSnapshot[] = [];

    const categorical = dataView?.categorical;
    if (!categorical) return { snapshots, measure1Name, measure2Name, globalMax1, globalMax2 };

    const cats        = categorical.categories ?? [];
    const categoryCat = cats.find(c => c.source.roles?.["category"]);
    const yearCat     = cats.find(c => c.source.roles?.["year"]);
    const series1     = categorical.values?.[0];
    const series2     = categorical.values?.[1];

    if (!series1) return { snapshots, measure1Name, measure2Name, globalMax1, globalMax2 };
    measure1Name = series1.source.displayName ?? "Indicateur 1";
    measure2Name = series2?.source.displayName ?? "Indicateur 2";

    const categoryVals = categoryCat?.values ?? [];
    const yearVals     = yearCat?.values     ?? [];
    const values1      = series1.values      ?? [];
    const values2      = series2?.values     ?? [];

    // 按年份分组
    const snapshotMap = new Map<string, { data: Map<string, [number, number]>; categories: string[] }>();

    for (let i = 0; i < values1.length; i++) {
        if (values1[i] == null && values2[i] == null) continue;
        if (categoryVals[i] == null) continue;              // skip blank/unmatched categories
        const cat  = String(categoryVals[i]);
        const year = String(yearVals[i]     ?? "");
        const v1   = typeof values1[i] === "number" ? (values1[i] as number) : 0;
        const v2   = typeof values2[i] === "number" ? (values2[i] as number) : 0;

        if (!snapshotMap.has(year)) snapshotMap.set(year, { data: new Map(), categories: [] });
        const snap = snapshotMap.get(year)!;
        if (!snap.data.has(cat)) snap.categories.push(cat);
        snap.data.set(cat, [v1, v2]);

        if (v1 > globalMax1) globalMax1 = v1;
        if (v2 > globalMax2) globalMax2 = v2;
    }

    for (const [year, { data, categories }] of snapshotMap) {
        snapshots.push({ year, data, categories });
    }

    snapshots.sort((a, b) => {
        const na = parseFloat(a.year), nb = parseFloat(b.year);
        return isNaN(na) || isNaN(nb) ? a.year.localeCompare(b.year) : na - nb;
    });

    return { snapshots, measure1Name, measure2Name, globalMax1, globalMax2 };
}

// 从 categorical dataView 提取高亮地区集合
// 返回 null = 无选择（全部正常显示）
// 返回 Set  = 被高亮的地区名称集合
// 双指标时检查 values[0]（measure1）的 highlights，两个指标高亮状态一致
export function parseHighlightedCategories(dataView: DataView): Set<string> | null {
    const categorical = dataView?.categorical;
    const series1     = categorical?.values?.[0];
    const highlights  = series1?.highlights;
    if (!highlights) return null;

    const cats        = categorical!.categories ?? [];
    const categoryCat = cats.find(c => c.source.roles?.["category"]);
    const categoryVals = categoryCat?.values ?? [];

    const highlighted = new Set<string>();
    for (let i = 0; i < highlights.length; i++) {
        if (highlights[i] != null) {
            highlighted.add(String(categoryVals[i] ?? ""));
        }
    }
    return highlighted;
}
