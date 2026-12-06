/** My match in JS (tooltip and panel header), the same formula as the map expression (SPEC.md §6). */
import type { AreaRecord, Direction, Meta } from '@/api/types';

export interface MatchResult {
  score: number | null;
  used: number;
  chosen: number;
}

/** pctOf returns the raw ascending percentile (0–100) of a layer for the area, or null. */
export function computeMatch(meta: Meta, priorities: Record<string, number>, pctOf: (layerId: string) => number | null): MatchResult {
  const layers = new Map(meta.layers.map((l) => [l.id, l]));
  const chosen = meta.chips.filter((c) => (priorities[c.id] ?? 0) > 0);
  let num = 0;
  let den = 0;
  let used = 0;
  for (const chip of chosen) {
    let cn = 0;
    let cd = 0;
    for (const inp of chip.inputs) {
      const l = layers.get(inp.layer);
      if (!l) continue;
      const p = pctOf(l.id);
      if (p === null) continue;
      const dir: Direction = inp.direction ?? l.direction;
      cn += inp.weight * (dir === 'lower_better' ? 100 - p : p);
      cd += inp.weight;
    }
    if (cd > 0) {
      const w = priorities[chip.id] ?? 1;
      num += w * (cn / cd);
      den += w;
      used += 1;
    }
  }
  const score = den > 0 && used >= chosen.length / 2 ? Math.round(num / den) : null;
  return { score, used, chosen: chosen.length };
}

export function pctFromTileProps(props: Record<string, unknown>): (layerId: string) => number | null {
  return (id) => {
    const v = props[`p_${id}`];
    return v === undefined || v === null || v === '' ? null : Number(v);
  };
}

/** The API's pct_city is oriented (100 = best); turn it back into the ascending percentile. */
export function pctFromRecord(meta: Meta, rec: AreaRecord): (layerId: string) => number | null {
  const layers = new Map(meta.layers.map((l) => [l.id, l]));
  return (id) => {
    const l = layers.get(id);
    const m = l ? rec.metrics[l.metric] : undefined;
    if (!l || !m || m.pct_city === null || m.status !== 'ok') return null;
    return l.direction === 'lower_better' ? 100 - m.pct_city : m.pct_city;
  };
}
