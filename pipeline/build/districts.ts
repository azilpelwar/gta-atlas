/**
 * Zoomed-out district view (docs/DECISIONS.md D-176). Below `zoom.district_until` the map draws about 16 large
 * shapes instead of hundreds of neighbourhoods and tracts: Toronto's six former municipalities, Durham's eight
 * municipalities, and Mississauga and Brampton as whole cities (no ward boundaries are loaded).
 *
 * A district's value for a layer is the population-weighted mean of its main areas' values (tor_nbhd, mis_area,
 * ct_area). Districts are ranked across the whole GTA (owner decision, 2026-12-06): 16 shapes cannot be ranked
 * within each city. The legend says so. Districts are never stored as areas: they have no panel, page or search
 * entry; clicking one zooms in.
 */
import type pg from 'pg';
import type { PipelineConfig } from '../config.js';
import { classBreaks, classOf, percentiles } from '../scoring.js';

type Q = pg.ClientBase;

export const CLASS_NA = 6;

/** SQL expression: the district a main area belongs to. */
const DISTRICT_OF = `CASE
    WHEN a.city = 'toronto' THEN coalesce(nullif(a.district, ''), 'Toronto')
    WHEN a.city = 'durham' THEN coalesce(nullif(a.district, ''), 'Durham Region')
    WHEN a.city = 'mississauga' THEN 'Mississauga'
    WHEN a.city = 'brampton' THEN 'Brampton'
    ELSE initcap(a.city) END`;

export interface DistrictSummary {
  /** Layer id → 6 GTA-wide class breaks, or null when fewer than 2 districts have a value. */
  classes: Record<string, number[] | null>;
  count: number;
}

/** Population-weighted mean; plain mean when no area has a population. */
export function weightedMean(rows: { value: number; pop: number }[]): number | null {
  if (rows.length === 0) return null;
  const w = rows.reduce((s, r) => s + Math.max(0, r.pop), 0);
  if (w <= 0) return rows.reduce((s, r) => s + r.value, 0) / rows.length;
  return rows.reduce((s, r) => s + r.value * Math.max(0, r.pop), 0) / w;
}

/** Builds stg.tl_district (one row per district, c_lXX classes and p_lXX percentiles) and returns the breaks. */
export async function buildDistricts(db: Q, v: string, cfg: PipelineConfig): Promise<DistrictSummary> {
  await db.query(`DROP TABLE IF EXISTS stg.tl_district`);
  await db.query(
    `CREATE UNLOGGED TABLE stg.tl_district AS
     SELECT row_number() OVER (ORDER BY d.city, d.name)::int AS fid,
            'district_' || d.city || '_' || trim(both '-' from regexp_replace(lower(d.name), '[^a-z0-9]+', '-', 'g')) AS id,
            d.name, d.city, 'district'::text AS unit, 0 AS lc, d.population,
            ST_Transform(ST_SimplifyPreserveTopology(d.geom, 0.0002), 3857) AS geom
       FROM (SELECT ${DISTRICT_OF} AS name, a.city, sum(coalesce(a.population, 0))::int AS population,
                    ST_Multi(ST_CollectionExtract(ST_MakeValid(ST_Union(ST_SnapToGrid(a.geom, 0.00001))), 3)) AS geom
               FROM areas a WHERE a.version = $1 AND a.unit IN ('tor_nbhd', 'mis_area', 'ct_area')
              GROUP BY 1, 2) d`,
    [v],
  );
  const vals = await db.query<{ district: string; city: string; metric_id: string; value: number; pop: number }>(
    `SELECT ${DISTRICT_OF} AS district, a.city, m.metric_id, m.value, coalesce(a.population, 0) AS pop
       FROM areas a JOIN area_metrics m ON m.version = a.version AND m.area_id = a.id
      WHERE a.version = $1 AND a.unit IN ('tor_nbhd', 'mis_area', 'ct_area')
        AND m.value IS NOT NULL AND m.status IN ('ok', 'stale', 'low_confidence')`,
    [v],
  );
  const ids = await db.query<{ id: string; name: string; city: string }>(`SELECT id, name, city FROM stg.tl_district`);
  const idOf = new Map(ids.rows.map((r) => [`${r.city}|${r.name}`, r.id]));
  const byMetric = new Map<string, Map<string, { value: number; pop: number }[]>>();
  for (const r of vals.rows) {
    const id = idOf.get(`${r.city}|${r.district}`);
    if (!id) continue;
    const m = byMetric.get(r.metric_id) ?? new Map();
    const list = m.get(id) ?? [];
    list.push({ value: Number(r.value), pop: Number(r.pop) });
    m.set(id, list);
    byMetric.set(r.metric_id, m);
  }

  const classes: Record<string, number[] | null> = {};
  const { winsor_low, winsor_high } = cfg.layers.scoring;
  for (const l of cfg.layers.layers) {
    await db.query(`ALTER TABLE stg.tl_district ADD COLUMN c_${l.id} int, ADD COLUMN p_${l.id} int`);
    const per = byMetric.get(l.metric) ?? new Map<string, { value: number; pop: number }[]>();
    const rows = [...per.entries()]
      .map(([id, list]) => ({ id, value: weightedMean(list) }))
      .filter((r): r is { id: string; value: number } => r.value !== null && Number.isFinite(r.value));
    const breaks = rows.length >= 2 ? classBreaks(rows.map((r) => r.value), winsor_low, winsor_high) : null;
    classes[l.id] = breaks;
    const pct = percentiles(rows);
    const upd = rows.map((r) => ({ id: r.id, c: breaks ? classOf(r.value, breaks) : CLASS_NA, p: Math.round(pct.get(r.id) ?? 50) }));
    await db.query(`UPDATE stg.tl_district SET c_${l.id} = ${CLASS_NA}`);
    if (upd.length) {
      await db.query(
        `UPDATE stg.tl_district d SET c_${l.id} = t.c, p_${l.id} = t.p
           FROM unnest($1::text[], $2::int[], $3::int[]) AS t(id, c, p) WHERE d.id = t.id`,
        [upd.map((u) => u.id), upd.map((u) => u.c), upd.map((u) => u.p)],
      );
    }
  }
  return { classes, count: ids.rows.length };
}
