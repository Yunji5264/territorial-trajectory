"use strict";

import powerbi from "powerbi-visuals-api";
import DataView = powerbi.DataView;

export interface DualBarData {
    category: string;
    value1: number;
    value2: number;
}

export interface DualFrame {
    bars: DualBarData[];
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
        // Structure: category (outer) → year (inner) → values
        // Pivot to year → categories for snapshots
        const yearDataMap = new Map<string, Map<string, [number, number]>>();
        const yearCatOrder = new Map<string, string[]>();

        for (const catNode of rootChildren) {
            if (catNode.isSubtotal || catNode.value == null) continue;
            const cat = String(catNode.value);
            for (const yearNode of catNode.children ?? []) {
                const raw1 = yearNode.values?.[0]?.value;
                const raw2 = yearNode.values?.[1]?.value;
                if (raw1 == null && raw2 == null) continue;
                const year = String(yearNode.value ?? "");
                const v1 = typeof raw1 === "number" ? raw1 : 0;
                const v2 = typeof raw2 === "number" ? raw2 : 0;
                if (!yearDataMap.has(year)) { yearDataMap.set(year, new Map()); yearCatOrder.set(year, []); }
                const yData = yearDataMap.get(year)!;
                if (!yData.has(cat)) yearCatOrder.get(year)!.push(cat);
                yData.set(cat, [v1, v2]);
                if (v1 > globalMax1) globalMax1 = v1;
                if (v2 > globalMax2) globalMax2 = v2;
            }
        }
        for (const [year, data] of yearDataMap) {
            if (data.size > 0) snapshots.push({ year, data, categories: yearCatOrder.get(year)! });
        }
    } else {
        const data = new Map<string, [number, number]>();
        const categories: string[] = [];
        for (const catNode of rootChildren) {
            if (catNode.isSubtotal || catNode.value == null) continue;
            const raw1 = catNode.values?.[0]?.value;
            const raw2 = catNode.values?.[1]?.value;
            if (raw1 == null && raw2 == null) continue;
            const cat = String(catNode.value);
            const v1 = typeof raw1 === "number" ? raw1 : 0;
            const v2 = typeof raw2 === "number" ? raw2 : 0;
            data.set(cat, [v1, v2]);
            categories.push(cat);
            if (v1 > globalMax1) globalMax1 = v1;
            if (v2 > globalMax2) globalMax2 = v2;
        }
        if (data.size > 0) snapshots.push({ year: "", data, categories });
    }

    // Sort chronologically
    snapshots.sort((a, b) => {
        const na = parseFloat(a.year), nb = parseFloat(b.year);
        return isNaN(na) || isNaN(nb) ? a.year.localeCompare(b.year) : na - nb;
    });

    return { snapshots, measure1Name, measure2Name, globalMax1, globalMax2 };
}

function snapshotToFrame(
    data: Map<string, [number, number]>,
    categories: string[],
    year: string,
    trend?: Map<string, [number, number]>
): DualFrame {
    return {
        bars: categories.map(cat => {
            const [v1, v2] = data.get(cat) ?? [0, 0];
            return { category: cat, value1: v1, value2: v2 };
        }),
        year,
        trend
    };
}

export function buildAllDualFrames(
    snapshots: DualSnapshot[],
    steps = 30,
    topN = Infinity
): DualFrame[] {
    if (snapshots.length === 0) return [];

    const allCats = snapshots[0].categories;

    // Top N by peak value (max of v1, v2) across all snapshots — NOT by dataView order
    let categories: string[];
    if (topN >= allCats.length) {
        categories = allCats;
    } else {
        const peak = new Map<string, number>();
        for (const snap of snapshots) {
            for (const cat of allCats) {
                const [v1, v2] = snap.data.get(cat) ?? [0, 0];
                peak.set(cat, Math.max(peak.get(cat) ?? 0, v1, v2));
            }
        }
        categories = [...allCats]
            .sort((a, b) => (peak.get(b) ?? 0) - (peak.get(a) ?? 0))
            .slice(0, topN);
    }

    if (snapshots.length === 1) {
        return [snapshotToFrame(snapshots[0].data, categories, snapshots[0].year)];
    }
    const frames: DualFrame[] = [];
    frames.push(snapshotToFrame(snapshots[0].data, categories, snapshots[0].year));

    for (let i = 0; i < snapshots.length - 1; i++) {
        const from = snapshots[i].data;
        const to   = snapshots[i + 1].data;
        const toYear = snapshots[i + 1].year;

        const trend = new Map<string, [number, number]>();
        for (const cat of categories) {
            const [f1, f2] = from.get(cat) ?? [0, 0];
            const [t1, t2] = to.get(cat)   ?? [0, 0];
            trend.set(cat, [Math.sign(t1 - f1), Math.sign(t2 - f2)]);
        }

        for (let f = 1; f <= steps; f++) {
            const t = f / steps;
            const interp = new Map<string, [number, number]>();
            for (const cat of categories) {
                const [f1, f2] = from.get(cat) ?? [0, 0];
                const [t1, t2] = to.get(cat)   ?? [0, 0];
                interp.set(cat, [f1 * (1 - t) + t1 * t, f2 * (1 - t) + t2 * t]);
            }
            frames.push(snapshotToFrame(interp, categories, toYear, trend));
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
    if (topN < categories.length) {
        categories = [...categories]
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
        return snapshotToFrame(interp, categories, year);
    });
}
