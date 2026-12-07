/**
 * The area record (SPEC.md §4, docs/API.md GET /areas/:id), built from one data version. Shared by the API and
 * the pipeline (area JSON files and pre-rendered area pages), so both always show the same numbers.
 */
import type { Queryable } from '../../db/pool.js';

export interface MetricOut {
  label: string;
  value: number | null;
  unit: string;
  pct_city: number | null;
  city_median: number | null;
  class: number | null;
  year: string;
  source: string;
  status: 'ok' | 'suppressed' | 'low_confidence' | 'not_available' | 'stale';
}

export interface BreakdownOut {
  label: string;
  unit: string;
  year: string;
  source: string;
  status: string;
  items: { label: string; value: number | null; count: number | null }[];
}

export interface AreaRecord {
  id: string;
  unit: string;
  name: string;
  slug: string;
  city: string;
  /** Toronto former municipality (Etobicoke, ...), Durham municipality or Brampton secondary plan (D-158). */
  district: string | null;
  /** Census tract number (e.g. "0577.12") for tract areas; null otherwise. */
  tract: string | null;
  parent: string | null;
  children: string[];
  population: number | null;
  centroid: { lat: number; lng: number };
  bbox: [number, number, number, number];
  low_confidence_reason: string | null;
  metrics: Record<string, MetricOut>;
  breakdowns: Record<string, BreakdownOut>;
  nearby_permits: { address: string; units: number | null; year: number | null; distance_m: number }[];
  /** Licensed child care centres within 1 km of the centre (the childcare_count_1km rule), closest first. */
  nearby_child_care: NearbyChildCare[];
  /** Public (EQAO) and private schools inside the area or within 1 km of its centre, closest first. */
  nearby_schools: NearbySchool[];
  updated: string;
  version: string;
}

export interface NearbyChildCare { name: string; address: string | null; spaces: number | null; distance_m: number }
export interface NearbySchool {
  name: string;
  /** public = publicly funded (public, Catholic or French board, with EQAO); private = Ontario's private school list. */
  kind: 'public' | 'private';
  level: string;
  board: string | null;
  eqao: number | null;
  website: string | null;
  distance_m: number;
}

/** How many named places each list carries (closest first). */
export const NEARBY_CHILD_CARE_LIMIT = 10;
export const NEARBY_SCHOOLS_LIMIT = 12;

export interface MetricLabel {
  label: string;
  unit: string;
  direction: 'higher_better' | 'lower_better' | 'neutral';
}

/** Labels, units and directions for every metric id, from the version's meta. */
export type MetricCatalogue = Record<string, MetricLabel>;

export async function loadAreaRecords(db: Queryable, version: string, ids: string[], catalogue: MetricCatalogue, lowPopulation = 500): Promise<AreaRecord[]> {
  if (ids.length === 0) return [];
  const areas = await db.query<{
    id: string; unit: string; name: string; slug: string; city: string; parent_id: string | null; population: number | null; district: string | null; tract: string | null;
    lat: number; lng: number; xmin: number; ymin: number; xmax: number; ymax: number; built_at: Date;
  }>(
    `SELECT a.id, a.unit, a.name, a.slug, a.city, a.parent_id, a.population, a.district, a.tract,
            ST_Y(a.centroid) AS lat, ST_X(a.centroid) AS lng,
            ST_XMin(a.geom) AS xmin, ST_YMin(a.geom) AS ymin, ST_XMax(a.geom) AS xmax, ST_YMax(a.geom) AS ymax, v.built_at
       FROM areas a JOIN data_versions v ON v.version = a.version
      WHERE a.version = $1 AND a.id = ANY($2::text[])`,
    [version, ids],
  );
  if (areas.rows.length === 0) return [];
  const found = areas.rows.map((r) => r.id);
  // A pool runs these in parallel; a single client (the pipeline) must run them one at a time.
  const thunks = [
    () => db.query<{ parent_id: string; id: string }>(`SELECT parent_id, id FROM areas WHERE version = $1 AND parent_id = ANY($2::text[]) ORDER BY id`, [version, found]),
    () => db.query<{ area_id: string; metric_id: string; value: number | null; pct_city: number | null; class: number | null; status: MetricOut['status']; year: string; source_id: string }>(
      `SELECT area_id, metric_id, value, pct_city, class, status, year, source_id FROM area_metrics WHERE version = $1 AND area_id = ANY($2::text[]) ORDER BY metric_id`,
      [version, found],
    ),
    // City median per metric and unit, for "value vs city median" (FR-10).
    () => db.query<{ unit: string; city: string; metric_id: string; median: number | null }>(
      `SELECT a.unit, a.city, m.metric_id, percentile_cont(0.5) WITHIN GROUP (ORDER BY m.value) AS median
         FROM area_metrics m JOIN areas a ON a.version = m.version AND a.id = m.area_id
        WHERE m.version = $1 AND m.status = 'ok' AND m.value IS NOT NULL
          AND (a.unit, a.city) IN (SELECT unit, city FROM areas WHERE version = $1 AND id = ANY($2::text[]))
        GROUP BY a.unit, a.city, m.metric_id`,
      [version, found],
    ),
    () => db.query<{ area_id: string; breakdown_id: string; items: BreakdownOut['items']; year: string; source_id: string; status: string }>(
      `SELECT area_id, breakdown_id, items, year, source_id, status FROM area_breakdowns WHERE version = $1 AND area_id = ANY($2::text[]) ORDER BY breakdown_id`,
      [version, found],
    ),
    // Nearby permits follow the recent-construction metric's rules (SPEC.md §5 L24, D-149, D-174): only areas whose
    // city has a permit source (the metric has a value), only permits issued in the metric's period, only the area's
    // own city's permits, and a permit in both Toronto files (active, then cleared) once. Largest first, so the
    // major permits (10+ new homes) counted in the panel lead the list.
    () => db.query<{ area_id: string; address: string; units: number | null; year: number | null; distance_m: number }>(
      `SELECT a.id AS area_id, x.address, x.units, x.year, x.distance_m FROM areas a
         JOIN area_metrics m ON m.version = a.version AND m.area_id = a.id AND m.metric_id = 'major_permits_1km' AND m.value IS NOT NULL
        CROSS JOIN LATERAL (
          SELECT * FROM (
            SELECT DISTINCT ON (split_part(p.id, ':', 2))
                   coalesce(p.attrs->>'address', p.name) AS address, nullif(p.attrs->>'units', '')::float8::int AS units,
                   substring(p.attrs->>'year' from '\\d{4}')::int AS year, round(ST_Distance(p.geom::geography, a.centroid::geography))::int AS distance_m,
                   p.id
              FROM pois p
             WHERE p.version = a.version AND p.type = 'permit' AND ST_DWithin(p.geom::geography, a.centroid::geography, 1000)
               AND coalesce(p.attrs->>'city', a.city) = a.city
               AND substring(p.attrs->>'year' from '\\d{4}')::int BETWEEN substring(m.year from '^\\d{4}')::int AND substring(m.year from '\\d{4}$')::int
             ORDER BY split_part(p.id, ':', 2), p.source_id) d
           ORDER BY d.units DESC NULLS LAST, d.year DESC, d.id LIMIT 5) x
        WHERE a.version = $1 AND a.id = ANY($2::text[]) AND a.unit <> 'peel_div'`,
      [version, found],
    ),
    // Child care centres counted by childcare_count_1km: any child_care point within 1 km of the centre (D-182).
    () => db.query<{ area_id: string } & NearbyChildCare>(
      `SELECT a.id AS area_id, x.name, x.address, x.spaces, x.distance_m FROM areas a
        CROSS JOIN LATERAL (
          SELECT p.name, nullif(trim(p.attrs->>'address'), '') AS address,
                 CASE WHEN p.attrs->>'spaces' ~ '^\\d+(\\.\\d+)?$' THEN (p.attrs->>'spaces')::float8::int END AS spaces,
                 round(ST_Distance(p.geom::geography, a.centroid::geography))::int AS distance_m
            FROM pois p
           WHERE p.version = a.version AND p.type = 'child_care' AND ST_DWithin(p.geom::geography, a.centroid::geography, 1000)
           ORDER BY distance_m, p.id LIMIT ${NEARBY_CHILD_CARE_LIMIT}) x
        WHERE a.version = $1 AND a.id = ANY($2::text[]) AND a.unit <> 'peel_div'
        ORDER BY a.id, x.distance_m, x.name`,
      [version, found],
    ),
    // Schools inside the area or within 1 km of its centre: public ones (elementary/secondary, with EQAO) and private
    // ones (hollow rings on the map, D-180). Closest to the centre first (D-182).
    () => db.query<{ area_id: string } & NearbySchool>(
      `SELECT a.id AS area_id, x.name, x.kind, x.level, x.board, x.eqao, x.website, x.distance_m FROM areas a
        CROSS JOIN LATERAL (
          SELECT p.name, CASE WHEN p.type = 'private_school' THEN 'private' ELSE 'public' END AS kind,
                 coalesce(p.attrs->>'level', '') AS level,
                 CASE WHEN p.type = 'school' THEN nullif(p.attrs->>'board', '') END AS board,
                 CASE WHEN p.type = 'school' AND p.attrs->'eqao'->>'status' = 'ok' THEN (p.attrs->'eqao'->>'value')::float8 END AS eqao,
                 CASE WHEN p.type = 'private_school' THEN nullif(p.attrs->>'website', '') END AS website,
                 round(ST_Distance(p.geom::geography, a.centroid::geography))::int AS distance_m
            FROM (
              -- Two index-friendly halves (geometry index for "inside", geography index for "within 1 km"), deduplicated.
              SELECT q.* FROM pois q WHERE q.version = a.version AND q.type IN ('school','private_school') AND ST_Contains(a.geom, q.geom)
              UNION
              SELECT q.* FROM pois q WHERE q.version = a.version AND q.type IN ('school','private_school')
                 AND ST_DWithin(q.geom::geography, a.centroid::geography, 1000)
            ) p
           WHERE p.type = 'private_school' OR p.attrs->>'level' LIKE 'elem%' OR p.attrs->>'level' LIKE 'sec%'
           ORDER BY distance_m, p.id LIMIT ${NEARBY_SCHOOLS_LIMIT}) x
        WHERE a.version = $1 AND a.id = ANY($2::text[]) AND a.unit <> 'peel_div'
        ORDER BY a.id, x.distance_m, x.name`,
      [version, found],
    ),
  ] as const;
  const parallel = 'totalCount' in db;
  const run = async <T,>(f: () => Promise<T>) => f();
  const results: unknown[] = [];
  if (parallel) results.push(...(await Promise.all(thunks.map((f) => run(f as () => Promise<unknown>)))));
  else for (const f of thunks) results.push(await (f as () => Promise<unknown>)());
  const [children, metrics, medians, breakdowns, permits, childCare, schools] = results as [
    Awaited<ReturnType<(typeof thunks)[0]>>, Awaited<ReturnType<(typeof thunks)[1]>>, Awaited<ReturnType<(typeof thunks)[2]>>,
    Awaited<ReturnType<(typeof thunks)[3]>>, Awaited<ReturnType<(typeof thunks)[4]>>, Awaited<ReturnType<(typeof thunks)[5]>>,
    Awaited<ReturnType<(typeof thunks)[6]>>,
  ];
  const medianOf = new Map(medians.rows.map((r) => [`${r.unit}|${r.city}|${r.metric_id}`, r.median]));
  return areas.rows.map((a) => {
    const ms: Record<string, MetricOut> = {};
    for (const m of metrics.rows.filter((x) => x.area_id === a.id)) {
      const cat = catalogue[m.metric_id] ?? { label: m.metric_id, unit: '', direction: 'neutral' as const };
      // pct_city is stored ascending; the API orients it so 100 is best (null for neutral layers).
      const pct = m.pct_city === null || cat.direction === 'neutral' ? null : cat.direction === 'lower_better' ? Math.round((100 - m.pct_city) * 10) / 10 : m.pct_city;
      const median = medianOf.get(`${a.unit}|${a.city}|${m.metric_id}`);
      ms[m.metric_id] = {
        label: cat.label,
        value: m.status === 'suppressed' || m.status === 'not_available' ? null : m.value,
        unit: cat.unit,
        pct_city: pct,
        city_median: median === undefined || median === null ? null : Math.round(median * 100) / 100,
        class: m.class,
        year: m.year,
        source: m.source_id,
        status: m.status,
      };
    }
    const bs: Record<string, BreakdownOut> = {};
    for (const b of breakdowns.rows.filter((x) => x.area_id === a.id)) {
      const cat = catalogue[`breakdown:${b.breakdown_id}`] ?? { label: b.breakdown_id, unit: '%' };
      bs[b.breakdown_id] = { label: cat.label, unit: cat.unit, year: b.year, source: b.source_id, status: b.status, items: b.items };
    }
    // An unknown population (census source not loaded) is not a small one: only a known count under the floor is.
    const small = a.unit !== 'peel_div' && a.population !== null && a.population < lowPopulation;
    return {
      id: a.id,
      unit: a.unit,
      name: a.name,
      slug: a.slug,
      city: a.city,
      district: a.district,
      tract: a.tract,
      parent: a.parent_id,
      children: children.rows.filter((c) => c.parent_id === a.id).map((c) => c.id),
      population: a.population,
      centroid: { lat: round6(a.lat), lng: round6(a.lng) },
      bbox: [round6(a.xmin), round6(a.ymin), round6(a.xmax), round6(a.ymax)],
      low_confidence_reason: small ? 'Few residents live here, so per-resident rates are misleading' : null,
      metrics: ms,
      breakdowns: bs,
      nearby_permits: permits.rows.filter((p) => p.area_id === a.id).map(({ address, units, year, distance_m }) => ({ address, units, year, distance_m })),
      nearby_child_care: childCare.rows.filter((c) => c.area_id === a.id).map(({ name, address, spaces, distance_m }) => ({ name, address, spaces, distance_m })),
      nearby_schools: schools.rows.filter((s) => s.area_id === a.id).map(({ name, kind, level, board, eqao, website, distance_m }) => ({
        name, kind, level, board, eqao: eqao === null ? null : Math.round(eqao * 10) / 10, website, distance_m })),
      updated: a.built_at.toISOString().slice(0, 10),
      version,
    };
  });
}

function round6(v: number): number {
  return Math.round(v * 1e6) / 1e6;
}
