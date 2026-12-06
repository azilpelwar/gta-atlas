/**
 * Join, aggregate and compute stages (SPEC.md §10.4–5): staging tables → versioned areas, POIs, overlays and
 * metrics. Spatial work is done in PostGIS; every query is parameterized by the version id.
 */
import type pg from 'pg';
import type { PipelineConfig } from './config.js';
import { classBreaks, classOf, percentiles } from './scoring.js';
import { emptyByCity } from '../src/lib/cities.js';

export const DISPLAY_UNITS = ['tor_nbhd', 'mis_area', 'ct_area', 'ct'] as const;
/** Units that are a city's main areas (map at city zoom, search, area pages, compare level "area"). */
export const MAIN_UNITS = ['tor_nbhd', 'mis_area', 'ct_area'] as const;

export interface SourceYears {
  [sourceId: string]: string;
}

type Q = pg.ClientBase;

export async function buildAreas(db: Q, v: string): Promise<void> {
  // Display units first: Toronto neighbourhoods (codes as given, E-05) and Mississauga areas (grouped by name).
  await db.query(
    `INSERT INTO areas (version, id, unit, city, name, slug, parent_id, population, geom, centroid, boundary_version)
     SELECT $1, k, unit, city, min(name), min(slug), NULL, NULL,
            ST_Multi(ST_CollectionExtract(ST_MakeValid(ST_Union(geom)), 3)),
            ST_PointOnSurface(ST_Union(geom)), min(boundary_version)
       FROM (SELECT *, CASE WHEN unit = 'tor_nbhd' THEN 'tor_nbhd_' || lpad(code, 3, '0') ELSE 'mis_area_' || slug END AS k
               FROM stg.boundaries WHERE unit IN ('tor_nbhd', 'mis_area')) b
      GROUP BY k, unit, city`,
    [v],
  );
  // Tract areas (Phase 2, D-132): cities with no official neighbourhoods use 2021 census tracts as their areas.
  // Their first name is the official area they sit in (D-158): the Brampton secondary plan, or the Durham community
  // (else municipality). nameTracts() then makes each name specific; the tract number is kept in its own column.
  await db.query(
    `INSERT INTO areas (version, id, unit, city, name, slug, parent_id, population, geom, centroid, boundary_version, district, tract)
     SELECT $1, 'ct_area_' || t.code, 'ct_area', t.city, t.name, '', NULL, NULL, t.geom, t.pt, t.boundary_version, t.district, t.tract
       FROM (
         SELECT DISTINCT ON (b.code) b.code, b.city, b.boundary_version,
                ST_Multi(ST_CollectionExtract(ST_MakeValid(b.geom), 3)) AS geom, ST_PointOnSurface(b.geom) AS pt,
                coalesce(nullif(b.name, ''), b.code) AS tract,
                CASE WHEN b.city = 'durham' THEN m.short ELSE l.label END AS district,
                coalesce(CASE WHEN b.city = 'durham' AND c.name IS NOT NULL AND lower(c.name) <> lower(coalesce(m.short, '')) THEN c.name END,
                         l.label, m.short, initcap(b.city)) AS name
           FROM stg.boundaries b
           LEFT JOIN LATERAL (SELECT replace(replace(replace(initcap(trim(x.name)), ' Of ', ' of '), ' And ', ' and '), ' The ', ' the ') AS label
                                FROM stg.boundaries x WHERE x.unit = 'label_area' AND x.city = b.city
                               AND ST_Contains(x.geom, ST_PointOnSurface(b.geom)) LIMIT 1) l ON true
           LEFT JOIN LATERAL (SELECT nullif(regexp_replace(x.name, '^(City|Town|Township|Municipality) of ', ''), '') AS short
                                FROM stg.boundaries x WHERE x.unit = 'muni' AND x.city = b.city
                               AND ST_Contains(x.geom, ST_PointOnSurface(b.geom)) LIMIT 1) m ON true
           LEFT JOIN LATERAL (SELECT p.name FROM stg.pois p WHERE p.type = 'community'
                               AND ST_DWithin(p.geom::geography, ST_PointOnSurface(b.geom)::geography, 4000)
                               ORDER BY p.geom::geography <-> ST_PointOnSurface(b.geom)::geography LIMIT 1) c ON true
          WHERE b.unit = 'ct_area'
          ORDER BY b.code) t`,
    [v],
  );
  // Census tracts: city and parent area come from where the tract's interior point falls (E-04: one parent).
  // First name = the parent area's name; nameTracts() adds a qualifier (D-158).
  await db.query(
    `INSERT INTO areas (version, id, unit, city, name, slug, parent_id, population, geom, centroid, boundary_version, tract)
     SELECT $1, 'ct_' || b.code, 'ct', p.city, p.name, 'ct-' || replace(b.code, '.', '-'), p.id, NULL,
            ST_Multi(ST_CollectionExtract(ST_MakeValid(b.geom), 3)), ST_PointOnSurface(b.geom), b.boundary_version,
            coalesce(nullif(b.name, ''), b.code)
       FROM stg.boundaries b
       JOIN LATERAL (SELECT a.id, a.city, a.name FROM areas a
                      WHERE a.version = $1 AND a.unit IN ('tor_nbhd', 'mis_area') AND ST_Contains(a.geom, ST_PointOnSurface(b.geom))
                      ORDER BY a.id LIMIT 1) p ON true
      WHERE b.unit = 'ct'`,
    [v],
  );
  await nameTracts(db, v);
  await db.query(
    `INSERT INTO areas (version, id, unit, city, name, slug, parent_id, population, geom, centroid, boundary_version)
     SELECT $1, 'peel_div_' || code, 'peel_div', 'mississauga', min(name), min(slug), NULL, NULL,
            ST_Multi(ST_CollectionExtract(ST_MakeValid(ST_Union(geom)), 3)), ST_PointOnSurface(ST_Union(geom)), min(boundary_version)
       FROM stg.boundaries WHERE unit = 'peel_div' GROUP BY code`,
    [v],
  );
  // Population from the census for each unit; police divisions sum the Mississauga areas inside them.
  await db.query(
    `UPDATE areas a SET population = c.value::int
       FROM stg.census c
      WHERE a.version = $1 AND c.area_id = a.id AND c.key = 'pop_total' AND c.value IS NOT NULL`,
    [v],
  );
  await db.query(
    `UPDATE areas d SET population = s.pop
       FROM (SELECT d2.id, sum(m.population)::int AS pop
               FROM areas d2 JOIN areas m ON m.version = d2.version AND m.unit = 'mis_area' AND ST_Contains(d2.geom, m.centroid)
              WHERE d2.version = $1 AND d2.unit = 'peel_div' GROUP BY d2.id) s
      WHERE d.version = $1 AND d.id = s.id`,
    [v],
  );
}

/** Compass qualifiers for tracts that share a name, from the shared group's centre (D-158). */
export const COMPASS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'] as const;

/**
 * Human-readable names for census tracts (D-158). Raw tract numbers ("Census tract 5350527.10") are replaced by:
 * 1. the named place (OpenStreetMap place=suburb|neighbourhood|quarter|village|hamlet) inside the tract, when there
 *    is one and it differs from the official area name; otherwise the official area name set at insert time;
 * 2. tracts left sharing a name get a compass qualifier from the group's centre: "Fletcher's Meadow (north-west)",
 *    "(central)", "(inner west)" / "(outer west)" for two in the same direction, and only for three or more the tract
 *    number. The tract number stays in areas.tract for the panel and search.
 * Also sets districts: Toronto's former municipality (Etobicoke, North York, ...) for neighbourhoods and their
 * tracts, from the City's former municipality boundaries (stg unit 'district').
 */
export async function nameTracts(db: Q, v: string): Promise<void> {
  await db.query(
    `UPDATE areas a SET name = pl.place
       FROM (SELECT a2.id,
                    (SELECT p.name FROM stg.pois p
                      WHERE p.type = 'place' AND ST_Contains(a2.geom, p.geom)
                        AND lower(p.name) <> lower(a2.name)
                        AND lower(p.name) NOT IN ('toronto', 'mississauga', 'brampton', 'durham', 'durham region')
                      ORDER BY p.geom <-> a2.centroid, p.name LIMIT 1) AS place
               FROM areas a2 WHERE a2.version = $1 AND a2.unit IN ('ct', 'ct_area')) pl
      WHERE a.version = $1 AND a.id = pl.id AND pl.place IS NOT NULL`,
    [v],
  );
  await db.query(
    `WITH grp AS (
       SELECT city, unit, name, ST_Centroid(ST_Collect(centroid)) AS c
         FROM areas WHERE version = $1 AND unit IN ('ct', 'ct_area') GROUP BY city, unit, name HAVING count(*) > 1
     ), d AS (
       SELECT a.id, a.city, a.unit, a.name, a.tract,
              ST_Distance(a.centroid::geography, g.c::geography) AS dist, ST_Azimuth(g.c, a.centroid) AS az
         FROM areas a JOIN grp g ON g.city = a.city AND g.unit = a.unit AND g.name = a.name
        WHERE a.version = $1
     ), b AS (
       SELECT d.*, CASE WHEN d.az IS NULL OR d.dist <= 0.25 * max(d.dist) OVER (PARTITION BY d.city, d.unit, d.name) THEN 'central'
                        ELSE ($2::text[])[(floor(mod((degrees(d.az) + 22.5)::numeric, 360) / 45))::int + 1] END AS dir
         FROM d
     ), r AS (
       SELECT b.*, count(*) OVER (PARTITION BY city, unit, name, dir) AS k,
              row_number() OVER (PARTITION BY city, unit, name, dir ORDER BY dist, id) AS rn
         FROM b
     )
     UPDATE areas a SET name = a.name || ' (' ||
            CASE WHEN r.k = 1 THEN r.dir
                 WHEN r.k = 2 AND r.dir <> 'central' THEN CASE WHEN r.rn = 1 THEN 'inner ' ELSE 'outer ' END || r.dir
                 ELSE r.dir || ', tract ' || coalesce(r.tract, a.id) END || ')'
       FROM r WHERE a.version = $1 AND a.id = r.id`,
    [v, [...COMPASS]],
  );
  await db.query(
    `UPDATE areas SET slug = trim(both '-' from regexp_replace(lower(name), '[^a-z0-9]+', '-', 'g'))
      WHERE version = $1 AND unit = 'ct_area'`,
    [v],
  );
  // Toronto districts (former municipalities). "Toronto" itself is shown as "Old Toronto".
  await db.query(
    `UPDATE areas a SET district = d.name
       FROM (SELECT a2.id,
                    (SELECT CASE WHEN lower(trim(x.name)) IN ('toronto', 'city of toronto') THEN 'Old Toronto'
                                 ELSE regexp_replace(initcap(trim(regexp_replace(x.name, '^(City|Borough) of ', '', 'i'))), ' Of ', ' of ') END
                       FROM stg.boundaries x WHERE x.unit = 'district' AND x.city = 'toronto' AND ST_Contains(x.geom, a2.centroid)
                      LIMIT 1) AS name
               FROM areas a2 WHERE a2.version = $1 AND a2.unit = 'tor_nbhd') d
      WHERE a.version = $1 AND a.id = d.id AND d.name IS NOT NULL`,
    [v],
  );
  await db.query(
    `UPDATE areas c SET district = p.district
       FROM areas p WHERE c.version = $1 AND p.version = $1 AND c.parent_id = p.id AND c.unit = 'ct' AND p.district IS NOT NULL`,
    [v],
  );
}

export async function buildPoisAndOverlays(db: Q, v: string, cfg: PipelineConfig): Promise<void> {
  const schoolPeriod = cfg.sources.find((s) => s.id === 'ont_schools')?.period ?? '';
  // Schools: EQAO summary per school (§5 L03). Elementary = Grade 3/6 reading, writing, math; secondary = Grade 9
  // math + OSSLT. A school whose results are all hidden is "suppressed", never 0 (E-07).
  await db.query(
    `INSERT INTO pois (version, id, type, name, source_id, attrs, geom)
     SELECT $1, p.id, p.type, p.name, p.source_id,
            p.attrs || jsonb_build_object('level', lower(coalesce(p.attrs->>'level', '')),
                                          'eqao', jsonb_build_object('value', e.avg, 'status', e.status, 'year', $2::text)),
            p.geom
       FROM stg.pois p
       CROSS JOIN LATERAL (
         SELECT CASE WHEN count(x.v) > 0 THEN round(avg(x.v)::numeric, 1)::float8 END AS avg,
                CASE WHEN count(x.v) > 0 THEN 'ok' WHEN bool_or(x.hidden) THEN 'suppressed' ELSE 'not_available' END AS status
           FROM (SELECT CASE WHEN val ~ '^[0-9.]+%?$' THEN replace(val, '%', '')::float8 END AS v,
                        val ~* '^(n/d|x|sp)$' AS hidden
                   FROM jsonb_each_text(p.attrs) AS kv(k, val)
                  WHERE (lower(coalesce(p.attrs->>'level','')) LIKE 'elem%' AND k IN ('g3_reading','g3_writing','g3_math','g6_reading','g6_writing','g6_math'))
                     OR (lower(coalesce(p.attrs->>'level','')) LIKE 'sec%' AND k IN ('g9_math','osslt'))) x
       ) e
      WHERE p.type = 'school'
     ON CONFLICT DO NOTHING`,
    [v, schoolPeriod],
  );
  await db.query(
    `INSERT INTO pois (version, id, type, name, source_id, attrs, geom)
     SELECT DISTINCT ON (id) $1, id, type, left(name, 200), source_id, attrs, geom FROM stg.pois WHERE type <> 'school' ORDER BY id
     ON CONFLICT DO NOTHING`,
    [v],
  );
  // Parks become POIs too (their interior point), so "nearest park" works in /nearby.
  await db.query(
    `INSERT INTO pois (version, id, type, name, source_id, attrs, geom)
     SELECT DISTINCT ON (id) $1, id, 'park', left(name, 200), source_id, jsonb_build_object('ha', round((ST_Area(geom::geography) / 10000)::numeric, 2)), ST_PointOnSurface(geom)
       FROM stg.parks ORDER BY id
     ON CONFLICT DO NOTHING`,
    [v],
  );
  await db.query(
    `INSERT INTO overlays (version, id, type, label, source_id, geom)
     SELECT DISTINCT ON (id) $1, id, type, left(label, 200), source_id, geom FROM stg.overlays
      WHERE type IN ('flood', 'airport_noise', 'future_transit', 'future_station', 'highway', 'rail') ORDER BY id`,
    [v],
  );
  // Where no flood map is available (e.g. Credit Valley Conservation not loaded), show a hatched area (§5 L25),
  // clipped to the two cities.
  await db.query(
    `INSERT INTO overlays (version, id, type, label, source_id, geom)
     SELECT $1, 'flood_unavailable:' || c.id, 'flood_unavailable', 'Flood map not available here', c.source_id,
            ST_CollectionExtract(ST_Intersection(c.geom, (SELECT ST_Union(geom) FROM areas WHERE version = $1 AND unit IN ('tor_nbhd','mis_area','ct_area'))), 3)
       FROM stg.coverage c
      WHERE NOT c.available
        AND NOT EXISTS (SELECT 1 FROM stg.overlays o WHERE o.type = 'flood' AND ST_Intersects(o.geom, c.geom) AND o.source_id <> 'trca_flood')`,
    [v],
  );
  await db.query(`DELETE FROM overlays WHERE version = $1 AND ST_IsEmpty(geom)`, [v]);
}

interface MetricRow {
  area_id: string;
  metric_id: string;
  value: number | null;
  status: string;
  year: string;
  source_id: string;
}

async function insertMetrics(db: Q, v: string, rows: MetricRow[]): Promise<void> {
  for (let i = 0; i < rows.length; i += 5000) {
    const b = rows.slice(i, i + 5000);
    await db.query(
      `INSERT INTO area_metrics (version, area_id, metric_id, value, status, year, source_id)
       SELECT $1, a, m, CASE WHEN s IN ('suppressed', 'not_available') THEN NULL ELSE val END, s, y, src
         FROM unnest($2::text[], $3::text[], $4::float8[], $5::text[], $6::text[], $7::text[]) AS t(a, m, val, s, y, src)
       ON CONFLICT (version, area_id, metric_id) DO NOTHING`,
      [v, b.map((r) => r.area_id), b.map((r) => r.metric_id), b.map((r) => r.value), b.map((r) => r.status), b.map((r) => r.year), b.map((r) => r.source_id)],
    );
  }
}

/** Runs a query returning (area_id, value[, status]) rows and stores them as one metric. */
async function metricFromQuery(db: Q, v: string, metric: string, year: string, source: string, sql: string, params: unknown[] = []): Promise<number> {
  const res = await db.query<{ area_id: string; value: number | null; status?: string }>(sql, [v, ...params]);
  await insertMetrics(
    db,
    v,
    res.rows.map((r) => ({ area_id: r.area_id, metric_id: metric, value: r.value === null ? null : Number(r.value), status: r.status ?? (r.value === null ? 'not_available' : 'ok'), year, source_id: source })),
  );
  return res.rowCount ?? 0;
}

/** Key prefix of each dynamic People panel breakdown (one census key per item, e.g. `vismin:Chinese`). */
const DYNAMIC_PREFIX: Record<string, string> = { languages_home: 'lang_home:', mother_tongue: 'mother_tongue:', visible_minority: 'vismin:', ethnic_origins: 'origin:' };

const DU = `a.version = $1 AND a.unit IN ('tor_nbhd', 'mis_area', 'ct_area', 'ct')`;

export async function buildCensusMetrics(db: Q, v: string, cfg: PipelineConfig): Promise<void> {
  const sources = await db.query<{ area_id: string; source_id: string }>(`SELECT DISTINCT ON (area_id) area_id, source_id FROM stg.census ORDER BY area_id, source_id`);
  const sourceOf = new Map(sources.rows.map((r) => [r.area_id, r.source_id]));
  const vals = await db.query<{ area_id: string; key: string; value: number | null; suppressed: boolean }>(
    // Live profiles carry no land area, so density falls back to the area's own boundary (geodesic km², D-129).
    `SELECT c.area_id, c.key, c.value, c.suppressed FROM stg.census c JOIN areas a ON a.version = $1 AND a.id = c.area_id
     UNION ALL
     SELECT a.id, 'land_area_km2', ST_Area(a.geom::geography) / 1e6, false FROM areas a
      WHERE a.version = $1 AND EXISTS (SELECT 1 FROM stg.census c WHERE c.area_id = a.id AND c.key = 'pop_total')
        AND NOT EXISTS (SELECT 1 FROM stg.census c WHERE c.area_id = a.id AND c.key = 'land_area_km2')`,
    [v],
  );
  const byArea = new Map<string, Map<string, { value: number | null; suppressed: boolean }>>();
  for (const r of vals.rows) {
    if (!byArea.has(r.area_id)) byArea.set(r.area_id, new Map());
    byArea.get(r.area_id)!.set(r.key, { value: r.value, suppressed: r.suppressed });
  }
  const areas = await db.query<{ id: string }>(`SELECT id FROM areas a WHERE ${DU}`, [v]);
  // Mississauga character areas: a breakdown the City's file lacks (household income, education 25–64, languages)
  // is summed from the area's census tracts (parent_id), like fillAreasFromTracts does for metrics (D-143).
  const kids = await db.query<{ area_id: string; ct_id: string; share: number }>(TRACT_MAP, [v]);
  const childrenOf = new Map<string, { id: string; share: number }[]>();
  for (const r of kids.rows) childrenOf.set(r.area_id, [...(childrenOf.get(r.area_id) ?? []), { id: r.ct_id, share: Number(r.share) }]);
  const tractFilled = new Map<string, Set<string>>();
  for (const [parent, children] of childrenOf) {
    const k = byArea.get(parent);
    if (!k) continue;
    for (const [bid, b] of Object.entries(cfg.census.breakdowns)) {
      const prefix = DYNAMIC_PREFIX[bid] ?? `${bid}:`;
      const has = b.items === 'dynamic' ? [...k.keys()].some((key) => key.startsWith(prefix)) : b.items.some((key) => k.has(key));
      if (has) continue;
      const sums = new Map<string, number>();
      for (const c of children) {
        for (const [key, x] of byArea.get(c.id) ?? []) {
          const wanted = key === b.total || (b.items === 'dynamic' ? key.startsWith(prefix) : b.items.includes(key));
          if (wanted && !x.suppressed && x.value !== null) sums.set(key, (sums.get(key) ?? 0) + x.value * c.share);
        }
      }
      if (sums.size === 0) continue;
      for (const [key, value] of sums) k.set(key, { value, suppressed: false });
      tractFilled.set(parent, (tractFilled.get(parent) ?? new Set()).add(bid));
    }
  }
  const rows: MetricRow[] = [];
  const breakdownRows: { area_id: string; id: string; items: unknown; year: string; source: string; status: string }[] = [];
  for (const { id } of areas.rows) {
    const k = byArea.get(id);
    const src = sourceOf.get(id) ?? 'census';
    for (const [metric, m] of Object.entries(cfg.census.metrics)) {
      const year = String(cfg.census.topics[m.topic]?.year ?? '');
      const get = (key?: string) => (key ? k?.get(key) : undefined);
      const inputs = m.formula === 'value' ? [get(m.key)] : [get(m.num), get(m.den)];
      if (!k || inputs.some((x) => x === undefined)) {
        rows.push({ area_id: id, metric_id: metric, value: null, status: 'not_available', year, source_id: src });
        continue;
      }
      if (inputs.some((x) => x!.suppressed || x!.value === null)) {
        rows.push({ area_id: id, metric_id: metric, value: null, status: inputs.some((x) => x!.suppressed) ? 'suppressed' : 'not_available', year, source_id: src });
        continue;
      }
      const [a, b] = inputs.map((x) => x!.value as number);
      let value: number | null = null;
      if (m.formula === 'value') value = a!;
      else if (m.formula === 'ratio') value = b! > 0 ? (a! / b!) * 100 : null;
      else if (m.formula === 'density') value = b! > 0 ? a! / b! : null;
      else if (m.formula === 'change') value = b! > 0 ? ((a! - b!) / b!) * 100 : null;
      rows.push({ area_id: id, metric_id: metric, value: value === null ? null : Math.round(value * 100) / 100, status: value === null ? 'not_available' : 'ok', year, source_id: src });
    }
    // People panel breakdowns (percentages of the items' total; counts kept for hover).
    for (const [bid, b] of Object.entries(cfg.census.breakdowns)) {
      const year = String(cfg.census.topics[b.topic]?.year ?? '');
      let items: { key: string; label: string; count: number | null; suppressed: boolean }[];
      if (b.items === 'dynamic') {
        const prefix = DYNAMIC_PREFIX[bid] ?? `${bid}:`;
        items = [...(k?.entries() ?? [])]
          .filter(([key]) => key.startsWith(prefix))
          .map(([key, x]) => ({ key, label: key.slice(prefix.length), count: x.value, suppressed: x.suppressed }));
      } else {
        items = b.items.filter((key) => k?.has(key)).map((key) => ({ key, label: cfg.census.labels[key] ?? key, count: k!.get(key)!.value, suppressed: k!.get(key)!.suppressed }));
      }
      const bsrc = tractFilled.get(id)?.has(bid) ? 'statcan_ct' : src;
      if (items.length === 0) {
        breakdownRows.push({ area_id: id, id: bid, items: [], year, source: bsrc, status: 'not_available' });
        continue;
      }
      // Shares are of the breakdown's whole population when the source publishes it (e.g. all residents for
      // visible minority groups, so "Not a visible minority" is the remainder), otherwise of the listed items.
      const whole = b.total ? k?.get(b.total) : undefined;
      const total = whole && !whole.suppressed && whole.value ? whole.value : items.reduce((s, x) => s + (x.count ?? 0), 0);
      let list = items.map((x) => ({ label: x.label, count: x.count, value: x.count !== null && total > 0 ? Math.round((x.count / total) * 1000) / 10 : null }));
      if (b.items === 'dynamic') list = list.sort((p, q) => (q.count ?? 0) - (p.count ?? 0) || p.label.localeCompare(q.label)).slice(0, b.top ?? 10);
      const status = items.every((x) => x.suppressed) ? 'suppressed' : 'ok';
      breakdownRows.push({ area_id: id, id: bid, items: status === 'suppressed' ? [] : list, year, source: bsrc, status });
    }
  }
  await insertMetrics(db, v, rows);
  for (let i = 0; i < breakdownRows.length; i += 2000) {
    const b = breakdownRows.slice(i, i + 2000);
    await db.query(
      `INSERT INTO area_breakdowns (version, area_id, breakdown_id, items, year, source_id, status)
       SELECT $1, a, id, it::jsonb, y, s, st FROM unnest($2::text[], $3::text[], $4::text[], $5::text[], $6::text[], $7::text[]) AS t(a, id, it, y, s, st)`,
      [v, b.map((r) => r.area_id), b.map((r) => r.id), b.map((r) => JSON.stringify(r.items)), b.map((r) => r.year), b.map((r) => r.source), b.map((r) => r.status)],
    );
  }
}

/**
 * Which census tracts stand for each Mississauga character area, with the share of the tract to count: the tracts
 * whose interior point is in the area (share 1, D-141), or for a small area that holds no tract's interior point, the
 * tracts it overlaps, by the share of each tract's land inside the area (D-147). Parameter $1 is the version.
 */
const TRACT_MAP = `
  SELECT c.parent_id AS area_id, c.id AS ct_id, 1.0::float8 AS share
    FROM areas c WHERE c.version = $1 AND c.unit = 'ct' AND c.parent_id LIKE 'mis_area_%'
  UNION ALL
  SELECT a.id, c.id, ST_Area(ST_Intersection(a.geom, c.geom)::geography) / nullif(ST_Area(c.geom::geography), 0)
    FROM areas a JOIN areas c ON c.version = a.version AND c.unit = 'ct' AND c.city = 'mississauga' AND ST_Intersects(a.geom, c.geom)
   WHERE a.version = $1 AND a.unit = 'mis_area'
     AND NOT EXISTS (SELECT 1 FROM areas k WHERE k.version = $1 AND k.unit = 'ct' AND k.parent_id = a.id)
     AND ST_Area(ST_Intersection(a.geom, c.geom)::geography) > 1000`;

/**
 * Mississauga character areas: census metrics the City's file lacks (income, low income, unemployment, age, ...)
 * are filled from the StatCan tracts whose interior point falls inside the area, weighted by tract population
 * (D-141). A weighted mean of tract medians approximates the area median; the row names `statcan_ct`.
 */
export async function fillAreasFromTracts(db: Q, v: string): Promise<void> {
  await db.query(
    // The tract map is materialised once: inlined, the planner re-ran the overlap areas for every metric row.
    `WITH tm AS MATERIALIZED (${TRACT_MAP}),
     t AS (
       SELECT tm.area_id, m.metric_id, m.value * CASE WHEN m.metric_id = 'population' THEN tm.share ELSE 1 END AS value,
              coalesce(c.population, 0) * tm.share AS w, m.year
         FROM tm
         JOIN areas c ON c.version = $1 AND c.id = tm.ct_id
         JOIN area_metrics m ON m.version = c.version AND m.area_id = c.id
        WHERE m.value IS NOT NULL AND m.source_id = 'statcan_ct' AND m.status IN ('ok', 'low_confidence')),
     agg AS (
       SELECT area_id, metric_id, max(year) AS year,
              CASE WHEN metric_id = 'population' THEN sum(value)
                   ELSE sum(value * w) / nullif(sum(w), 0) END AS value
         FROM t GROUP BY area_id, metric_id HAVING sum(w) > 0)
     UPDATE area_metrics m
        SET value = round(agg.value::numeric, 1)::float8, status = 'ok', source_id = 'statcan_ct', year = agg.year
       FROM agg
      WHERE m.version = $1 AND m.area_id = agg.area_id AND m.metric_id = agg.metric_id
        AND m.value IS NULL AND m.status = 'not_available'`,
    [v],
  );
}

/** Toronto Police MCI categories shown as their own panel metrics (per 1,000 residents per year). */
export const CRIME_TYPES: Record<string, string> = {
  Assault: 'crime_assault_rate',
  'Break and Enter': 'crime_bne_rate',
  'Auto Theft': 'crime_auto_theft_rate',
  Robbery: 'crime_robbery_rate',
  'Theft Over': 'crime_theft_over_rate',
};

export async function buildSafetyMetrics(db: Q, v: string, cfg: PipelineConfig): Promise<{ crimeYears: string; ksiYears: string }> {
  const lowEvents = cfg.layers.scoring.low_conf_events;
  const span = async (kind: string, n: number) => {
    const r = await db.query<{ max: number | null }>(`SELECT max(year) AS max FROM stg.incidents WHERE kind = $1`, [kind]);
    const max = r.rows[0]?.max ?? null;
    return max === null ? null : { from: max - n + 1, to: max };
  };
  const crime = await span('crime', Number(cfg.sources.find((s) => s.id === 'tps_mci')?.years ?? 3));
  const ksi = await span('ksi', Number(cfg.sources.find((s) => s.id === 'tps_ksi')?.years ?? 5));
  const crimeYears = crime ? `${crime.from}-${crime.to}` : '';
  const ksiYears = ksi ? `${ksi.from}-${ksi.to}` : '';

  // Toronto crime by neighbourhood: incidents carry the City's neighbourhood code; fall back to point-in-polygon.
  const countSql = (kind: string) => `
    WITH c AS (
      SELECT a.id AS area_id, count(i.*) AS n
        FROM areas a
        LEFT JOIN stg.incidents i ON i.kind = '${kind}' AND i.year BETWEEN $2 AND $3
              AND ((i.area_code IS NOT NULL AND a.id = 'tor_nbhd_' || i.area_code) OR (i.area_code IS NULL AND ST_Contains(a.geom, i.geom)))
       WHERE a.version = $1 AND a.unit = 'tor_nbhd'
       GROUP BY a.id)
    SELECT c.area_id, c.n, a.population FROM c JOIN areas a ON a.version = $1 AND a.id = c.area_id`;
  const rows: MetricRow[] = [];
  if (crime) {
    const r = await db.query<{ area_id: string; n: number; population: number | null }>(countSql('crime'), [v, crime.from, crime.to]);
    const years = crime.to - crime.from + 1;
    for (const x of r.rows) {
      const pop = x.population ?? 0;
      const low = pop < cfg.layers.scoring.low_conf_population || x.n < lowEvents;
      rows.push({ area_id: x.area_id, metric_id: 'crime_rate', value: pop > 0 ? Math.round(((x.n / years / pop) * 1000) * 100) / 100 : null, status: pop > 0 ? (low ? 'low_confidence' : 'ok') : 'not_available', year: crimeYears, source_id: 'tps_mci' });
      rows.push({ area_id: x.area_id, metric_id: 'crime_count_3yr', value: x.n, status: 'ok', year: crimeYears, source_id: 'tps_mci' });
    }
  }
  if (crime) {
    // Toronto crime by type (Phase 2.1): the same incidents split by Toronto Police's MCI category, per 1,000
    // residents per year. Categories outside the map below are not shown on their own.
    const r = await db.query<{ area_id: string; category: string; n: number; population: number | null }>(
      `SELECT a.id AS area_id, cat.category, count(i.*)::int AS n, a.population
         FROM areas a
         CROSS JOIN unnest($4::text[]) AS cat(category)
         LEFT JOIN stg.incidents i ON i.kind = 'crime' AND i.category = cat.category AND i.year BETWEEN $2 AND $3
               AND ((i.area_code IS NOT NULL AND a.id = 'tor_nbhd_' || i.area_code) OR (i.area_code IS NULL AND ST_Contains(a.geom, i.geom)))
        WHERE a.version = $1 AND a.unit = 'tor_nbhd'
        GROUP BY a.id, cat.category, a.population`,
      [v, crime.from, crime.to, Object.keys(CRIME_TYPES)],
    );
    const years = crime.to - crime.from + 1;
    for (const x of r.rows) {
      const pop = x.population ?? 0;
      rows.push({ area_id: x.area_id, metric_id: CRIME_TYPES[x.category]!, value: pop > 0 ? Math.round(((x.n / years / pop) * 1000) * 100) / 100 : null, status: pop > 0 ? (pop < cfg.layers.scoring.low_conf_population ? 'low_confidence' : 'ok') : 'not_available', year: crimeYears, source_id: 'tps_mci' });
    }
  }
  if (ksi) {
    const r = await db.query<{ area_id: string; n: number; population: number | null }>(countSql('ksi'), [v, ksi.from, ksi.to]);
    for (const x of r.rows) {
      const pop = x.population ?? 0;
      const low = pop < cfg.layers.scoring.low_conf_population || x.n < lowEvents;
      rows.push({ area_id: x.area_id, metric_id: 'ksi_rate', value: pop > 0 ? Math.round(((x.n / pop) * 1000) * 1000) / 1000 : null, status: pop > 0 ? (low ? 'low_confidence' : 'ok') : 'not_available', year: ksiYears, source_id: 'tps_ksi' });
      rows.push({ area_id: x.area_id, metric_id: 'ksi_count_5yr', value: x.n, status: 'ok', year: ksiYears, source_id: 'tps_ksi' });
    }
  }
  // Mississauga crime: Peel division totals from the annual report, per 1,000 residents (AC-05: division only).
  const peel = await db.query<{ area_id: string; value: number | null; year: string; population: number | null }>(
    `SELECT a.id AS area_id, z.value, z.year, a.population FROM areas a JOIN stg.zones z ON z.zone_unit = 'peel_div' AND a.id = 'peel_div_' || z.code
      WHERE a.version = $1 AND a.unit = 'peel_div'`,
    [v],
  );
  for (const x of peel.rows) {
    const pop = x.population ?? 0;
    rows.push({ area_id: x.area_id, metric_id: 'crime_rate', value: pop > 0 && x.value !== null ? Math.round(((x.value / pop) * 1000) * 100) / 100 : null, status: pop > 0 && x.value !== null ? 'ok' : 'not_available', year: x.year, source_id: 'peel_crime' });
    rows.push({ area_id: x.area_id, metric_id: 'crime_count_year', value: x.value, status: x.value === null ? 'not_available' : 'ok', year: x.year, source_id: 'peel_crime' });
  }
  // Peel crime by census tract (Phase 2, P2-4): Region of Peel's rate per resident, shown per 1,000. Brampton and
  // Mississauga tracts take their own tract's value; a Mississauga character area takes the population-weighted
  // mean of the tracts whose interior point falls inside it.
  const peelYear = cfg.sources.find((s) => s.id === 'peel_crime_ct')?.period ?? '';
  const peelCt = await db.query<{ area_id: string; value: number | null }>(
    `SELECT a.id AS area_id, round((z.value * 1000)::numeric, 2)::float8 AS value
       FROM areas a JOIN stg.zones z ON z.zone_unit = 'ct_rate' AND a.id IN ('ct_area_' || z.code, 'ct_' || z.code)
      WHERE a.version = $1 AND a.unit IN ('ct_area', 'ct')
     UNION ALL
     SELECT a.id, round((sum(z.value * 1000 * w.pop) / nullif(sum(w.pop), 0))::numeric, 2)::float8
       FROM areas a JOIN stg.zones z ON z.zone_unit = 'ct_rate' AND z.value IS NOT NULL AND (z.attrs->>'pop')::float8 > 0
                                    AND ST_Intersects(a.geom, z.geom)
       -- Tract residents counted in the area: all of them when the tract's interior point is inside, otherwise the
       -- share of the tract's land inside the area, so small areas holding no interior point still get a rate (D-147).
       CROSS JOIN LATERAL (SELECT (z.attrs->>'pop')::float8 * CASE WHEN ST_Contains(a.geom, ST_PointOnSurface(z.geom)) THEN 1
                                  ELSE ST_Area(ST_Intersection(a.geom, z.geom)::geography) / nullif(ST_Area(z.geom::geography), 0) END AS pop) w
      WHERE a.version = $1 AND a.unit = 'mis_area'
        AND (ST_Contains(a.geom, ST_PointOnSurface(z.geom))
             OR NOT EXISTS (SELECT 1 FROM stg.zones z2 WHERE z2.zone_unit = 'ct_rate' AND ST_Contains(a.geom, ST_PointOnSurface(z2.geom))))
        AND w.pop > 0
      GROUP BY a.id`,
    [v],
  );
  for (const x of peelCt.rows) {
    rows.push({ area_id: x.area_id, metric_id: 'crime_rate', value: x.value, status: x.value === null ? 'not_available' : 'ok', year: peelYear, source_id: 'peel_crime_ct' });
  }
  await insertMetrics(db, v, rows);
  return { crimeYears, ksiYears };
}

export async function buildAccessMetrics(db: Q, v: string, cfg: PipelineConfig): Promise<void> {
  const schoolYear = cfg.sources.find((s) => s.id === 'ont_schools')?.period ?? '';
  const year = (id: string) => cfg.sources.find((s) => s.id === id)?.period ?? new Date().getUTCFullYear().toString();
  const nearest = () => `
    SELECT a.id AS area_id,
           (SELECT round(ST_Distance(a.centroid::geography, p.geom::geography))::float8 FROM pois p
             WHERE p.version = $1 AND p.type = ANY($2::text[]) ORDER BY p.geom::geography <-> a.centroid::geography LIMIT 1) AS value
      FROM areas a WHERE ${DU}`;
  const within = (meters: number) => `
    SELECT a.id AS area_id,
           (SELECT count(*) FROM pois p WHERE p.version = $1 AND p.type = ANY($2::text[]) AND ST_DWithin(p.geom::geography, a.centroid::geography, ${meters}))::float8 AS value
      FROM areas a WHERE ${DU}`;

  // L03 Schools: average EQAO of elementary schools inside the area, else of the nearest 3 (§5).
  await metricFromQuery(db, v, 'eqao_avg', schoolYear, 'ont_schools', `
    SELECT a.id AS area_id,
           coalesce(
             (SELECT round(avg((p.attrs->'eqao'->>'value')::float8)::numeric, 1)::float8 FROM pois p
               WHERE p.version = $1 AND p.type = 'school' AND p.attrs->>'level' LIKE 'elem%' AND p.attrs->'eqao'->>'status' = 'ok' AND ST_Contains(a.geom, p.geom)),
             (SELECT round(avg(x.v)::numeric, 1)::float8 FROM (
                SELECT (p.attrs->'eqao'->>'value')::float8 AS v FROM pois p
                 WHERE p.version = $1 AND p.type = 'school' AND p.attrs->>'level' LIKE 'elem%' AND p.attrs->'eqao'->>'status' = 'ok'
                 ORDER BY p.geom::geography <-> a.centroid::geography LIMIT 3) x)) AS value
      FROM areas a WHERE ${DU}`);

  const stations = ['station'];
  await metricFromQuery(db, v, 'transit_dist_m', year('gtfs_stations'), 'gtfs_stations', `
    SELECT a.id AS area_id,
           (SELECT round(ST_Distance(a.centroid::geography, p.geom::geography))::float8 FROM pois p
             WHERE p.version = $1 AND p.type = ANY($2::text[]) AND p.attrs->>'mode' IN ('subway','lrt','go','transitway')
             ORDER BY p.geom::geography <-> a.centroid::geography LIMIT 1) AS value
      FROM areas a WHERE ${DU}`, [stations]);
  await metricFromQuery(db, v, 'frequent_stops_500m', year('gtfs_stations'), 'gtfs_stations', `
    SELECT a.id AS area_id,
           (SELECT count(*) FROM pois p WHERE p.version = $1 AND p.type = ANY($2::text[]) AND p.attrs->>'frequent' IN ('1','true')
              AND ST_DWithin(p.geom::geography, a.centroid::geography, 500))::float8 AS value
      FROM areas a WHERE ${DU}`, [stations]);

  await metricFromQuery(db, v, 'hospital_dist_m', year('ont_hospitals'), 'ont_hospitals', nearest(), [['hospital']]);
  await metricFromQuery(db, v, 'health_count_2km', year('osm'), 'osm', within(2000), [['health_centre', 'clinic']]);
  await metricFromQuery(db, v, 'grocery_dist_m', year('osm'), 'osm', nearest(), [['grocery']]);
  await metricFromQuery(db, v, 'grocery_count_1km', year('osm'), 'osm', within(1000), [['grocery']]);
  await metricFromQuery(db, v, 'library_dist_m', year('osm'), 'osm', nearest(), [['library']]);
  await metricFromQuery(db, v, 'community_dist_m', year('osm'), 'osm', nearest(), [['community_centre']]);
  await metricFromQuery(db, v, 'onramp_dist_m', year('osm'), 'osm', nearest(), [['onramp']]);
  // L19: places for daily needs within 800 m (grocery, pharmacy, café/restaurant, school, park, transit stop).
  await metricFromQuery(db, v, 'amenity_count', year('osm'), 'osm', within(800), [['grocery', 'pharmacy', 'cafe', 'school', 'park', 'station']]);
  // L23: Toronto counts come from the City's file; Peel and Durham from Ontario's geocoded file (D-159). Both load as
  // child_care points, so an area near a city line counts centres on both sides; each row names its city's source.
  await metricFromQuery(db, v, 'childcare_count_1km', year('ont_childcare'), 'ont_childcare', `${within(1000)} AND a.city = 'toronto'`, [['child_care']]);
  if (cfg.sources.some((s) => s.id === 'on_childcare' && s.enabled !== false))
    await metricFromQuery(db, v, 'childcare_count_1km', year('on_childcare'), 'on_childcare', `${within(1000)} AND a.city <> 'toronto'`, [['child_care']]);
  await metricFromQuery(db, v, 'childcare_spaces_per_100', year('ont_childcare'), 'ont_childcare', `
    SELECT a.id AS area_id,
           -- Only the City of Toronto file publishes spaces (D-159): other cities stay "not available", never 0.
           CASE WHEN a.city = 'toronto' AND kids.value > 0 THEN round((coalesce(sp.spaces, 0) / kids.value * 100)::numeric, 1)::float8 END AS value
      FROM areas a
      LEFT JOIN stg.census kids ON kids.area_id = a.id AND kids.key = 'age_0_4'
      LEFT JOIN LATERAL (SELECT sum(nullif(p.attrs->>'spaces', '')::float8) AS spaces FROM pois p
                          WHERE p.version = $1 AND p.type = 'child_care' AND ST_Contains(a.geom, p.geom)) sp ON true
     WHERE ${DU}`);

  // L24: new residential units with permits issued in the last 5 years of data; major permits within 1 km.
  const permitYear = await db.query<{ max: number | null }>(
    `SELECT max(substring(attrs->>'year' from '\\d{4}')::int) AS max FROM pois WHERE version = $1 AND type = 'permit'`,
    [v],
  );
  const pmax = permitYear.rows[0]?.max ?? null;
  if (pmax !== null) {
    // Each city's permits come from its own file (D-149): an area is counted only against its own city's permits,
    // and a city with no permit file loaded gets "not available" rather than 0.
    const loaded = await db.query<{ source_id: string }>(`SELECT DISTINCT source_id FROM pois WHERE version = $1 AND type = 'permit'`, [v]);
    const bySource = cfg.sources.filter((s) => s.poi_type === 'permit' && loaded.rows.some((r) => r.source_id === s.id));
    const period5 = `${pmax - 4}-${pmax}`;
    // Sources that cover the same cities are counted together; a permit listed in two files (active, then cleared)
    // is counted once, by its permit number.
    const groups = new Map<string, string[]>();
    for (const s of bySource) groups.set((s.covers ?? []).join(','), [...(groups.get((s.covers ?? []).join(',')) ?? []), s.id]);
    for (const [cityKey, ids] of groups) {
      const cities = cityKey ? cityKey.split(',') : [];
      // Tag each permit with the city whose file it came from, so the panel's nearby list (API) uses the same
      // city rule as these metrics: a Brampton area never lists Mississauga permits across the boundary.
      if (cities.length === 1)
        await db.query(`UPDATE pois SET attrs = attrs || jsonb_build_object('city', $3::text) WHERE version = $1 AND type = 'permit' AND source_id = ANY($2::text[])`, [v, ids, cities[0]]);
      const permits = `(SELECT DISTINCT ON (split_part(p.id, ':', 2)) p.geom, p.attrs FROM pois p
                         WHERE p.version = $1 AND p.type = 'permit' AND p.source_id = ANY($3::text[])
                           AND substring(p.attrs->>'year' from '\\d{4}')::int >= $2
                         ORDER BY split_part(p.id, ':', 2), p.source_id)`;
      await metricFromQuery(db, v, 'new_units_5y', period5, ids[0] ?? 'tor_permits', `
        WITH pm AS ${permits}
        SELECT a.id AS area_id,
               coalesce((SELECT sum(nullif(pm.attrs->>'units', '')::float8) FROM pm WHERE ST_Contains(a.geom, pm.geom)), 0) AS value
          FROM areas a WHERE ${DU} AND a.city = ANY($4::text[])`, [pmax - 4, ids, cities]);
      await metricFromQuery(db, v, 'major_permits_1km', period5, ids[0] ?? 'tor_permits', `
        WITH pm AS ${permits}
        SELECT a.id AS area_id,
               (SELECT count(*) FROM pm WHERE nullif(pm.attrs->>'units', '')::float8 >= 10
                  AND ST_DWithin(pm.geom::geography, a.centroid::geography, 1000))::float8 AS value
          FROM areas a WHERE ${DU} AND a.city = ANY($4::text[])`, [pmax - 4, ids, cities]);
    }
    const covered = bySource.flatMap((s) => s.covers ?? []);
    for (const metric of ['new_units_5y', 'major_permits_1km'])
      await metricFromQuery(db, v, metric, period5, bySource[0]?.id ?? 'tor_permits', `
        SELECT a.id AS area_id, NULL::float8 AS value FROM areas a WHERE ${DU} AND NOT (a.city = ANY($2::text[]))`, [covered]);
  }

  // Phase 2 P2-5: active development applications within 1 km of the area centre, from each city's own file
  // (Toronto, Mississauga site plans, Brampton OPA/ZBA/subdivision and site plans; D-160). A city with no file
  // loaded gets "not available", never 0.
  const devLoaded = await db.query<{ source_id: string; y: string | null }>(
    `SELECT source_id, max(substring(attrs->>'submitted' from '\\d{4}')) AS y FROM pois WHERE version = $1 AND type = 'dev_app' GROUP BY source_id`,
    [v],
  );
  if (devLoaded.rows.length > 0) {
    const devSources = cfg.sources.filter((s) => s.poi_type === 'dev_app' && devLoaded.rows.some((r) => r.source_id === s.id));
    const covering = (city: string) => devSources.filter((s) => (s.covers ?? ['toronto']).some((c) => c === city));
    const dy = devLoaded.rows.map((r) => r.y).filter(Boolean).sort().at(-1) ?? '';
    for (const city of ['toronto', 'mississauga', 'brampton', 'durham']) {
      const srcs = covering(city);
      await metricFromQuery(db, v, 'dev_apps_1km', dy, srcs[0]?.id ?? 'tor_devapps', `
        SELECT a.id AS area_id,
               CASE WHEN cardinality($3::text[]) > 0 THEN
                 (SELECT count(*) FROM pois p WHERE p.version = $1 AND p.type = 'dev_app' AND ST_DWithin(p.geom::geography, a.centroid::geography, 1000))::float8
               END AS value
          FROM areas a WHERE ${DU} AND a.city = $2`, [city, srcs.map((s) => s.id)]);
    }
  }

  // L17 Parks: city park polygons inside the cities whose park file loaded (Toronto, Mississauga), OpenStreetMap
  // parks everywhere else (Brampton and Durham in Phase 2, or any city whose file failed). The parks are unioned
  // once (in UTM 17N metres) and cut into small indexed pieces, so each area only intersects nearby pieces;
  // a per-area union of thousands of park polygons took tens of minutes on the real data.
  await db.query(`DROP TABLE IF EXISTS park_src, park_cover`);
  await db.query(`
    CREATE TEMP TABLE park_src AS
    WITH src AS (SELECT p.geom, CASE WHEN p.source_id IN ('tor_parks','mis_parks') THEN 'city' ELSE 'osm' END AS kind,
                        CASE p.source_id WHEN 'tor_parks' THEN 'toronto' WHEN 'mis_parks' THEN 'mississauga' END AS city FROM stg.parks p),
         city_cover AS (SELECT ST_Union(ST_SimplifyPreserveTopology(a.geom, 0.0005)) AS g FROM areas a
                         WHERE a.version = $1 AND a.unit IN ('tor_nbhd', 'mis_area') AND a.city IN (SELECT city FROM src WHERE kind = 'city')),
         u AS (SELECT ST_Union(ST_MakeValid(ST_SimplifyPreserveTopology(ST_Transform(s.geom, 26917), 2))) AS g
                 FROM src s, city_cover c
                WHERE s.kind = 'city' OR c.g IS NULL OR NOT ST_Intersects(c.g, ST_PointOnSurface(s.geom)))
    SELECT sd.g FROM u, LATERAL ST_Dump(u.g) d, LATERAL ST_Subdivide(d.geom, 256) AS sd(g)`, [v]);
  await db.query(`CREATE INDEX ON park_src USING gist (g)`);
  await db.query(`
    CREATE TEMP TABLE park_cover AS
    WITH u AS (SELECT ST_Union(ST_Buffer(g, 500, 4)) AS g FROM park_src)
    SELECT sd.g FROM u, LATERAL ST_Dump(u.g) d, LATERAL ST_Subdivide(d.geom, 256) AS sd(g)`);
  await db.query(`CREATE INDEX ON park_cover USING gist (g)`);
  const inArea = (table: string) => `coalesce((SELECT sum(ST_Area(ST_Intersection(a.ag, c.g))) FROM ${table} c WHERE ST_Intersects(c.g, a.ag)), 0)`;
  const areasM = `(SELECT a.id, a.population, ST_Transform(a.geom, 26917) AS ag FROM areas a WHERE ${DU}) a`;
  await metricFromQuery(db, v, 'park_ha_per_1000', year('tor_parks'), 'tor_parks', `
    SELECT a.id AS area_id,
           CASE WHEN coalesce(a.population, 0) > 0 THEN round((${inArea('park_src')} / 10000 / a.population * 1000)::numeric, 2)::float8 END AS value
      FROM ${areasM}`);
  await metricFromQuery(db, v, 'park_500m_share', year('tor_parks'), 'tor_parks', `
    SELECT a.id AS area_id, round((${inArea('park_cover')} / nullif(ST_Area(a.ag), 0) * 100)::numeric, 1)::float8 AS value
      FROM ${areasM}`);
  // Outside Toronto and Mississauga the parks come from OpenStreetMap, so say so on those rows.
  await db.query(
    `UPDATE area_metrics m SET source_id = 'osm' FROM areas a
      WHERE m.version = $1 AND a.version = $1 AND a.id = m.area_id AND m.metric_id IN ('park_ha_per_1000', 'park_500m_share')
        AND a.city NOT IN (SELECT DISTINCT CASE source_id WHEN 'tor_parks' THEN 'toronto' WHEN 'mis_parks' THEN 'mississauga' END FROM stg.parks WHERE source_id IN ('tor_parks','mis_parks'))`,
    [v],
  );
  await db.query(`DROP TABLE IF EXISTS park_src, park_cover`);
}

export async function buildEnvironmentMetrics(db: Q, v: string, cfg: PipelineConfig): Promise<void> {
  const period = (id: string) => cfg.sources.find((s) => s.id === id)?.period ?? String(new Date().getUTCFullYear());
  // L25 flood: share of land inside the regulatory flood plain; "not_available" where no flood map covers the
  // area (never reported as 0, AC-17).
  await metricFromQuery(db, v, 'flood_share', period('trca_flood'), 'trca_flood', `
    SELECT a.id AS area_id,
           CASE WHEN un.covered < 0.5 THEN NULL
                ELSE round((coalesce((SELECT ST_Area(ST_Intersection(a.geom, ST_Union(o.geom))) FROM overlays o
                                     WHERE o.version = $1 AND o.type = 'flood' AND ST_Intersects(o.geom, a.geom)), 0) / nullif(ST_Area(a.geom), 0) * 100)::numeric, 1)::float8 END AS value
      FROM areas a
      CROSS JOIN LATERAL (SELECT 1 - coalesce((SELECT ST_Area(ST_Intersection(a.geom, ST_Union(o.geom))) FROM overlays o
                                               WHERE o.version = $1 AND o.type = 'flood_unavailable' AND ST_Intersects(o.geom, a.geom)), 0) / nullif(ST_Area(a.geom), 0) AS covered) un
     WHERE ${DU}`);
  // L21 noise: share in an airport NEF 25+ zone, distance to highways and rail, and a 0–100 exposure index:
  // mean of (NEF share), (highway proximity: 100 at 0 m → 0 at 2 km) and (rail proximity: 100 at 0 m → 0 at 1 km).
  const noise = await db.query<{ area_id: string; nef: number; hwy: number | null; rail: number | null }>(
    `SELECT a.id AS area_id,
            coalesce((SELECT ST_Area(ST_Intersection(a.geom, ST_Union(o.geom))) FROM overlays o WHERE o.version = $1 AND o.type = 'airport_noise' AND ST_Intersects(o.geom, a.geom)), 0) / nullif(ST_Area(a.geom), 0) * 100 AS nef,
            (SELECT ST_Distance(a.centroid::geography, o.geom::geography) FROM overlays o WHERE o.version = $1 AND o.type = 'highway' ORDER BY o.geom <-> a.centroid LIMIT 1) AS hwy,
            (SELECT ST_Distance(a.centroid::geography, o.geom::geography) FROM overlays o WHERE o.version = $1 AND o.type = 'rail' ORDER BY o.geom <-> a.centroid LIMIT 1) AS rail
       FROM areas a WHERE ${DU}`,
    [v],
  );
  const y = period('osm');
  // With no airport contours loaded, "0% in a noise zone" is missing coverage, not a measured zero (D-173): the
  // index then averages the highway and rail parts only, and nef_share is blanked with its source (D-127).
  const nefLoaded = ((await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM overlays WHERE version = $1 AND type = 'airport_noise'`, [v])).rows[0]?.n ?? 0) > 0;
  const rows: MetricRow[] = [];
  for (const r of noise.rows) {
    const hwyP = r.hwy === null ? 0 : Math.max(0, 100 - r.hwy / 20);
    const railP = r.rail === null ? 0 : Math.max(0, 100 - r.rail / 10);
    const score = nefLoaded ? (r.nef + hwyP + railP) / 3 : (hwyP + railP) / 2;
    rows.push({ area_id: r.area_id, metric_id: 'nef_share', value: nefLoaded ? Math.round(r.nef * 10) / 10 : null, status: nefLoaded ? 'ok' : 'not_available', year: period('pearson_nef'), source_id: 'pearson_nef' });
    rows.push({ area_id: r.area_id, metric_id: 'highway_dist_m', value: r.hwy === null ? null : Math.round(r.hwy), status: r.hwy === null ? 'not_available' : 'ok', year: y, source_id: 'osm' });
    rows.push({ area_id: r.area_id, metric_id: 'rail_dist_m', value: r.rail === null ? null : Math.round(r.rail), status: r.rail === null ? 'not_available' : 'ok', year: y, source_id: 'osm' });
    rows.push({ area_id: r.area_id, metric_id: 'noise_score', value: Math.round(score * 10) / 10, status: 'ok', year: y, source_id: 'osm' });
  }
  await insertMetrics(db, v, rows);

  // L26 heat: mean summer surface temperature of grid cells inside the area minus the city mean (§5).
  const heatYears = String(cfg.sources.find((s) => s.id === 'landsat_lst')?.years ?? '');
  await metricFromQuery(db, v, 'heat_delta_c', heatYears, 'landsat_lst', `
    WITH cell AS (SELECT value, ST_Centroid(geom) AS c FROM stg.grid),
    city AS (SELECT a.city, avg(cell.value) AS mean FROM areas a JOIN cell ON ST_Contains(a.geom, cell.c)
              WHERE a.version = $1 AND a.unit IN ('tor_nbhd', 'mis_area', 'ct_area') GROUP BY a.city)
    SELECT a.id AS area_id, round((avg(cell.value) - min(city.mean))::numeric, 1)::float8 AS value
      FROM areas a JOIN city ON city.city = a.city LEFT JOIN cell ON ST_Contains(a.geom, cell.c)
     WHERE ${DU} GROUP BY a.id`);
  await metricFromQuery(db, v, 'canopy_pct', period('tree_canopy'), 'tree_canopy', `
    SELECT a.id AS area_id, z.value FROM areas a JOIN stg.zones z ON z.zone_unit = 'area' AND z.code = a.id WHERE ${DU}`);
  // L14 rents: the CMHC zone containing the area's centre (shown with "Shown by CMHC zone").
  await metricFromQuery(db, v, 'rent_avg', '', 'cmhc_rents', `
    SELECT a.id AS area_id, z.value FROM areas a
      JOIN LATERAL (SELECT value FROM stg.zones WHERE zone_unit = 'cmhc_zone' AND geom IS NOT NULL AND ST_Contains(geom, a.centroid) ORDER BY code LIMIT 1) z ON true
     WHERE ${DU}`);
  await db.query(
    `UPDATE area_metrics m SET year = z.year FROM (SELECT max(year) AS year FROM stg.zones WHERE zone_unit = 'cmhc_zone') z
      WHERE m.version = $1 AND m.metric_id = 'rent_avg'`,
    [v],
  );
  // L22 internet: share of dwellings in the area where 50/10 Mbps is available. Live records are dissemination
  // blocks carrying their own share and dwelling count (D-151); a record without them counts as one home, met or not.
  await metricFromQuery(db, v, 'internet_50_10_pct', period('ised_broadband'), 'ised_broadband', `
    SELECT a.id AS area_id,
           (SELECT round((sum(w * s) / nullif(sum(w), 0))::numeric, 0)::float8
              FROM (SELECT coalesce(nullif(p.attrs->>'dwellings', '')::float8, 1) AS w,
                           coalesce(nullif(p.attrs->>'share', '')::float8, CASE WHEN p.attrs->>'meets' IN ('1','true') THEN 100 ELSE 0 END) AS s
                      FROM pois p WHERE p.version = $1 AND p.type = 'broadband' AND ST_Contains(a.geom, p.geom)) x) AS value
      FROM areas a WHERE ${DU}`);
}

/** Every display area gets a row for every layer metric (AC-03); missing ones become not_available. */
export async function fillMissing(db: Q, v: string, cfg: PipelineConfig): Promise<void> {
  for (const l of cfg.layers.layers) {
    await db.query(
      `INSERT INTO area_metrics (version, area_id, metric_id, value, status, year, source_id)
       SELECT $1, a.id, $2, NULL, 'not_available', '', $3 FROM areas a
        WHERE a.version = $1 AND (a.unit = ANY($4::text[]) OR (a.unit = 'peel_div' AND $2 = 'crime_rate'))
       ON CONFLICT DO NOTHING`,
      [v, l.metric, l.sources[0] ?? 'unknown', [...DISPLAY_UNITS]],
    );
  }
}

/**
 * Metric rows whose source failed to load become not_available. Each row names the source its value comes from,
 * so this is per row: a census metric built from tor_profiles stays when the generic census source is missing.
 */
export async function blankMissingSourceMetrics(db: Q, v: string, missing: string[]): Promise<void> {
  await db.query(
    `UPDATE area_metrics SET value = NULL, status = 'not_available'
      WHERE version = $1 AND status <> 'not_available' AND source_id = ANY($2::text[])`,
    [v, missing],
  );
}

/**
 * OpenStreetMap is queried for one bounding box. When the last good file predates a wider box (e.g. Durham's
 * eastern municipalities added in Phase 2), areas outside the file's extent would get distances to points far away;
 * those rows become not_available until a fresh OSM file covers them.
 */
export async function blankOutsideOsmExtent(db: Q, v: string): Promise<void> {
  await db.query(
    `UPDATE area_metrics m SET value = NULL, status = 'not_available'
       FROM areas a, (SELECT ST_SetSRID(ST_Expand(ST_Extent(geom)::geometry, 0.01), 4326) AS e FROM pois WHERE version = $1 AND source_id = 'osm') x
      WHERE m.version = $1 AND a.version = $1 AND a.id = m.area_id AND m.source_id = 'osm' AND m.status <> 'not_available'
        AND x.e IS NOT NULL AND NOT ST_Contains(x.e, a.centroid)`,
    [v],
  );
}

/**
 * A source that covers only some cities (`covers` in config/sources.yaml, e.g. the City of Toronto child care file)
 * gives "not available" elsewhere, never a count of 0 or a distance to the nearest point across a city line.
 */
export async function blankOutsideSourceCities(db: Q, v: string, cfg: PipelineConfig): Promise<void> {
  for (const s of cfg.sources.filter((x) => x.covers?.length)) {
    await db.query(
      `UPDATE area_metrics m SET value = NULL, status = 'not_available'
         FROM areas a
        WHERE m.version = $1 AND a.version = $1 AND a.id = m.area_id AND m.source_id = $2 AND m.status <> 'not_available'
          AND NOT (a.city = ANY($3::text[]))`,
      [v, s.id, s.covers],
    );
  }
}

/**
 * §6 Low confidence: areas under 500 residents are flagged on every metric (shown hatched, excluded from breaks).
 * An area whose population is unknown (census not loaded) is not flagged: "few residents" would be a guess.
 */
export async function markLowConfidence(db: Q, v: string, cfg: PipelineConfig): Promise<void> {
  await db.query(
    `UPDATE area_metrics m SET status = 'low_confidence'
       FROM areas a
      WHERE m.version = $1 AND a.version = $1 AND a.id = m.area_id AND m.status = 'ok'
        AND a.unit IN ('tor_nbhd', 'mis_area', 'ct_area', 'ct') AND a.population IS NOT NULL AND a.population < $2
        AND m.metric_id NOT IN ('crime_count_3yr', 'ksi_count_5yr', 'population')`,
    [v, cfg.layers.scoring.low_conf_population],
  );
}

export interface LayerClasses {
  [city: string]: { [unit: string]: number[] | null };
}

export interface ScoreSummary {
  classes: Record<string, LayerClasses>;
  scored: Record<string, Record<string, boolean>>;
  unitsWithData: Record<string, Record<string, string[]>>;
  years: Record<string, string>;
}

/** Percentiles (within city, per unit) and quantile classes for every layer metric (§6). */
export async function scoreLayers(db: Q, v: string, cfg: PipelineConfig): Promise<ScoreSummary> {
  const summary: ScoreSummary = { classes: {}, scored: {}, unitsWithData: {}, years: {} };
  const { min_units_per_city, winsor_low, winsor_high } = cfg.layers.scoring;
  for (const l of cfg.layers.layers) {
    summary.classes[l.id] = emptyByCity(() => ({}));
    summary.scored[l.id] = emptyByCity(() => false);
    summary.unitsWithData[l.id] = emptyByCity(() => [] as string[]);
    const res = await db.query<{ area_id: string; unit: string; city: string; value: number | null; status: string; year: string }>(
      `SELECT m.area_id, a.unit, a.city, m.value, m.status, m.year FROM area_metrics m JOIN areas a ON a.version = m.version AND a.id = m.area_id
        WHERE m.version = $1 AND m.metric_id = $2`,
      [v, l.metric],
    );
    const years = [...new Set(res.rows.filter((r) => r.year).map((r) => r.year))].sort();
    summary.years[l.id] = years.join(', ');
    const groups = new Map<string, typeof res.rows>();
    for (const r of res.rows) {
      const key = `${r.city}|${r.unit}`;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key)!.push(r);
    }
    const updates: { id: string; pct: number | null; cls: number | null }[] = [];
    for (const [key, rows] of [...groups.entries()].sort()) {
      const [city, unit] = key.split('|') as [string, string];
      const ok = rows.filter((r) => r.status === 'ok' && r.value !== null).map((r) => ({ id: r.area_id, value: r.value as number }));
      if (ok.length > 0 && !summary.unitsWithData[l.id]![city]!.includes(unit)) summary.unitsWithData[l.id]![city]!.push(unit);
      const breaks = classBreaks(ok.map((r) => r.value), winsor_low, winsor_high);
      summary.classes[l.id]![city]![unit] = breaks;
      const isDisplay = unit === 'tor_nbhd' || unit === 'mis_area' || unit === 'ct_area' || unit === 'peel_div';
      // §6 Too few units: fewer than 10 units with data in a city → no percentiles, so the layer can't feed My match.
      const scoredHere = ok.length >= min_units_per_city;
      if (isDisplay && scoredHere) summary.scored[l.id]![city] = true;
      const pcts = scoredHere ? percentiles(ok) : new Map<string, number>();
      for (const r of rows) {
        const cls = breaks && r.value !== null && (r.status === 'ok' || r.status === 'low_confidence') ? classOf(r.value, breaks) : null;
        updates.push({ id: r.area_id, pct: r.status === 'ok' ? (pcts.get(r.area_id) ?? null) : null, cls });
      }
    }
    if (updates.length) {
      await db.query(
        `UPDATE area_metrics m SET pct_city = u.pct, class = u.cls
           FROM unnest($3::text[], $4::float8[], $5::int[]) AS u(id, pct, cls)
          WHERE m.version = $1 AND m.metric_id = $2 AND m.area_id = u.id`,
        [v, l.metric, updates.map((u) => u.id), updates.map((u) => u.pct), updates.map((u) => u.cls)],
      );
    }
  }
  return summary;
}
