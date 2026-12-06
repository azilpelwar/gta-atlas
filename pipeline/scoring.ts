/**
 * Scoring rules (SPEC.md §6): within-city percentiles with average rank for ties, winsorized quantile class
 * breaks, low-confidence exclusion, and the too-few-units rule. Pure functions so they are easy to test.
 */

export interface ScoreInput {
  id: string;
  value: number;
}

/** Percentile 0–100 of each value within the group, ascending, ties share their average rank. */
export function percentiles(rows: ScoreInput[]): Map<string, number> {
  const out = new Map<string, number>();
  const n = rows.length;
  if (n === 0) return out;
  if (n === 1) {
    out.set(rows[0]!.id, 50);
    return out;
  }
  const sorted = [...rows].sort((a, b) => a.value - b.value || a.id.localeCompare(b.id));
  let i = 0;
  while (i < n) {
    let j = i;
    while (j + 1 < n && sorted[j + 1]!.value === sorted[i]!.value) j++;
    const avgRank = (i + j) / 2; // 0-based average rank
    const pct = (avgRank / (n - 1)) * 100;
    for (let k = i; k <= j; k++) out.set(sorted[k]!.id, round(pct, 1));
    i = j + 1;
  }
  return out;
}

/** Linear-interpolated quantile (same definition as PostgreSQL percentile_cont). */
export function quantile(sortedValues: number[], q: number): number {
  const n = sortedValues.length;
  if (n === 0) return NaN;
  if (n === 1) return sortedValues[0]!;
  const pos = q * (n - 1);
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sortedValues[lo]! + (sortedValues[hi]! - sortedValues[lo]!) * (pos - lo);
}

/** 6 break values for 5 quantile classes, after winsorizing at [low, high]. */
export function classBreaks(values: number[], low = 0.01, high = 0.99): number[] | null {
  if (values.length < 2) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const lo = quantile(sorted, low);
  const hi = quantile(sorted, high);
  const w = sorted.map((v) => Math.min(hi, Math.max(lo, v)));
  return [0, 0.2, 0.4, 0.6, 0.8, 1].map((q) => round(quantile(w, q), 4));
}

/** Class index 0–4 for a value given the 6 breaks (values outside the winsorized range clamp to the ends). */
export function classOf(value: number, breaks: number[]): number {
  let cls = 0;
  for (let k = 1; k <= 4; k++) if (value > breaks[k]!) cls = k;
  return cls;
}

export function round(v: number, d: number): number {
  const f = 10 ** d;
  return Math.round(v * f) / f;
}

export interface MatchInput {
  weight: number;
  score: number | null; // chip score 0–100, null = no data for this area
}

/**
 * My match (§6 Formula): weighted mean of chip scores over the chips that have data for this area.
 * Returns null when fewer than half the chosen priorities have data ("Not enough data").
 */
export function matchScore(chips: MatchInput[]): { score: number | null; used: number; chosen: number } {
  const chosen = chips.filter((c) => c.weight > 0);
  const withData = chosen.filter((c) => c.score !== null);
  if (chosen.length === 0) return { score: null, used: 0, chosen: 0 };
  if (withData.length < chosen.length / 2) return { score: null, used: withData.length, chosen: chosen.length };
  const wsum = withData.reduce((s, c) => s + c.weight, 0);
  const score = withData.reduce((s, c) => s + c.weight * (c.score as number), 0) / wsum;
  return { score: Math.round(score), used: withData.length, chosen: chosen.length };
}
