/**
 * Build stage: vector tiles from PostGIS (ST_AsMVT) written into PMTiles archives (SPEC.md §15 Tile specification,
 * docs/DECISIONS.md D-105). Colours come from the class index baked into each feature, so switching layers only
 * changes a paint property in the browser. Raw values live in the area JSON / API, not in tiles, except the
 * percentiles My match needs. L13 data never enters a tile (AC-14).
 */
import { gzipSync } from 'node:zlib';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type pg from 'pg';
import { latLngToCell, cellToBoundary } from 'h3-js';
import type { PipelineConfig } from '../config.js';
import { PmtilesWriter } from './pmtiles-writer.js';
import { classBreaks, classOf } from '../scoring.js';
import { CITIES, MAIN_UNITS } from '../../src/lib/cities.js';

type Q = pg.ClientBase;

interface TileLayer {
  name: string;
  table: string; // stg.tl_<name>, columns: fid int, geom geometry(3857), plus properties
  minZoom: number;
  maxZoom: number;
}

/** Fallback when an archive has no features: the original Toronto + Mississauga box. */
const DEFAULT_BOUNDS: [number, number, number, number] = [-79.9, 43.4, -79.05, 43.9];

/**
 * Tile range from the data itself. A fixed Toronto + Mississauga box left Durham (east of -79.05) and north Brampton
 * without tiles at street zoom once Phase 2 added them (D-176).
 */
async function boundsOf(db: Q, tables: string[]): Promise<[number, number, number, number]> {
  const r = await db.query<{ x1: number | null; y1: number | null; x2: number | null; y2: number | null }>(
    `SELECT ST_XMin(e) AS x1, ST_YMin(e) AS y1, ST_XMax(e) AS x2, ST_YMax(e) AS y2
       FROM (SELECT ST_Transform(ST_SetSRID(ST_Extent(geom)::geometry, 3857), 4326) AS e
               FROM (${tables.map((t) => `SELECT geom FROM ${t}`).join(' UNION ALL ')}) u) t`,
  );
  const b = r.rows[0];
  if (!b || b.x1 === null || b.y1 === null || b.x2 === null || b.y2 === null) return DEFAULT_BOUNDS;
  return [b.x1, b.y1, b.x2, b.y2];
}

function lng2tile(lng: number, z: number) {
  return Math.floor(((lng + 180) / 360) * 2 ** z);
}
function lat2tile(lat: number, z: number) {
  const r = (lat * Math.PI) / 180;
  return Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 2 ** z);
}

async function columnsOf(db: Q, table: string): Promise<string[]> {
  const [schema, name] = table.split('.') as [string, string];
  const r = await db.query<{ column_name: string }>(
    `SELECT column_name FROM information_schema.columns WHERE table_schema = $1 AND table_name = $2 AND column_name NOT IN ('geom', 'fid') ORDER BY ordinal_position`,
    [schema, name],
  );
  return r.rows.map((x) => x.column_name);
}

async function writeArchive(db: Q, file: string, layers: TileLayer[], metadata: Record<string, unknown>): Promise<number> {
  const writer = new PmtilesWriter();
  const cols = new Map<string, string[]>();
  for (const l of layers) {
    await db.query(`CREATE INDEX IF NOT EXISTS ${l.table.replace('.', '_')}_gix ON ${l.table} USING gist (geom)`);
    await db.query(`ANALYZE ${l.table}`);
    cols.set(l.name, await columnsOf(db, l.table));
  }
  const BOUNDS = await boundsOf(db, layers.map((l) => l.table));
  const minZoom = Math.min(...layers.map((l) => l.minZoom));
  const maxZoom = Math.max(...layers.map((l) => l.maxZoom));
  for (let z = minZoom; z <= maxZoom; z++) {
    const active = layers.filter((l) => z >= l.minZoom && z <= l.maxZoom);
    if (!active.length) continue;
    const x0 = lng2tile(BOUNDS[0], z);
    const x1 = lng2tile(BOUNDS[2], z);
    const y0 = lat2tile(BOUNDS[3], z);
    const y1 = lat2tile(BOUNDS[1], z);
    for (let x = x0; x <= x1; x++) {
      for (let y = y0; y <= y1; y++) {
        const parts: Buffer[] = [];
        for (const l of active) {
          const props = cols.get(l.name)!.map((c) => `t."${c}"`).join(', ');
          const r = await db.query<{ mvt: Buffer | null; n: number }>(
            `WITH env AS (SELECT ST_TileEnvelope($1, $2, $3) AS e),
                  q AS (SELECT t.fid${props ? `, ${props}` : ''},
                               ST_AsMVTGeom(t.geom, env.e, 4096, 64, true) AS geom
                          FROM ${l.table} t, env WHERE t.geom && env.e)
             SELECT ST_AsMVT(q, $4, 4096, 'geom', 'fid' ORDER BY q.fid) AS mvt, count(*)::int AS n FROM q WHERE q.geom IS NOT NULL`,
            [z, x, y, l.name],
          );
          const row = r.rows[0];
          if (row && row.n > 0 && row.mvt && row.mvt.length > 0) parts.push(row.mvt);
        }
        if (parts.length) writer.addTile(z, x, y, gzipSync(Buffer.concat(parts), { level: 6 }));
      }
    }
  }
  const vectorLayers = layers.map((l) => ({ id: l.name, minzoom: l.minZoom, maxzoom: l.maxZoom, fields: Object.fromEntries(cols.get(l.name)!.map((c) => [c, 'String'])) }));
  const buf = writer.finish({
    minZoom,
    maxZoom,
    bounds: BOUNDS,
    center: [-79.5, 43.65, 10],
    metadata: { ...metadata, vector_layers: vectorLayers },
  });
  await writeFile(file, buf);
  return writer.size;
}

/** Status code in tiles: 0–4 class, 5 low confidence (hatched), 6 hidden or not available (grey). */
const CLASS_LOW = 5;
const CLASS_NA = 6;

export async function buildTiles(db: Q, v: string, cfg: PipelineConfig, outDir: string, opts: { periods: { crime: string; ksi: string } }): Promise<Record<string, string>> {
  await mkdir(outDir, { recursive: true });
  const attribution = '© OpenStreetMap contributors; City of Toronto; City of Mississauga; Government of Ontario; Statistics Canada';
  const layerMetrics = cfg.layers.layers.map((l) => ({ id: l.id, metric: l.metric }));

  // ---- Area polygons: one table per unit, with class + percentile per layer --------------------------
  const selectCols = layerMetrics
    .map(
      ({ id, metric }) => `
        max(CASE WHEN m.metric_id = '${metric}' THEN CASE WHEN m.status = 'low_confidence' THEN ${CLASS_LOW} WHEN m.status IN ('ok','stale') THEN m.class ELSE ${CLASS_NA} END END)::int AS c_${id},
        max(CASE WHEN m.metric_id = '${metric}' THEN m.pct_city END)::int AS p_${id}`,
    )
    .join(',');
  for (const unit of ['tor_nbhd', 'mis_area', 'ct_area', 'ct', 'peel_div']) {
    await db.query(`DROP TABLE IF EXISTS stg.tl_${unit}`);
    await db.query(
      `CREATE UNLOGGED TABLE stg.tl_${unit} AS
       SELECT row_number() OVER (ORDER BY a.id)::int AS fid, a.id, a.name, a.city, a.unit,
              CASE WHEN coalesce(a.population, 0) < $3 AND a.unit <> 'peel_div' THEN 1 ELSE 0 END AS lc,
              ${selectCols},
              ST_Transform(ST_SimplifyPreserveTopology(a.geom, 0.00005), 3857) AS geom
         FROM areas a LEFT JOIN area_metrics m ON m.version = a.version AND m.area_id = a.id
        WHERE a.version = $1 AND a.unit = $2
        GROUP BY a.id, a.name, a.city, a.unit, a.population, a.geom`,
      [v, unit, cfg.layers.scoring.low_conf_population],
    );
  }

  // ---- Hexes (H3 res 8) for Toronto crime and collisions at street zoom ------------------------------
  const [cf, ct] = opts.periods.crime ? opts.periods.crime.split('-').map(Number) : [0, -1];
  const [kf, kt] = opts.periods.ksi ? opts.periods.ksi.split('-').map(Number) : [0, -1];
  const inc = await db.query<{ kind: string; x: number; y: number }>(
    `SELECT i.kind, ST_X(i.geom) AS x, ST_Y(i.geom) AS y FROM stg.incidents i
      WHERE ((i.kind = 'crime' AND i.year BETWEEN $1 AND $2) OR (i.kind = 'ksi' AND i.year BETWEEN $3 AND $4))
        AND EXISTS (SELECT 1 FROM areas a WHERE a.version = $5 AND a.unit = 'tor_nbhd' AND ST_Contains(a.geom, i.geom))`,
    [cf, ct, kf, kt, v],
  );
  const hex = new Map<string, { crime: number; ksi: number }>();
  for (const r of inc.rows) {
    const h = latLngToCell(r.y, r.x, 8);
    const e = hex.get(h) ?? { crime: 0, ksi: 0 };
    if (r.kind === 'crime') e.crime++;
    else e.ksi++;
    hex.set(h, e);
  }
  const hexIds = [...hex.keys()].sort();
  const crimeBreaks = classBreaks(hexIds.map((h) => hex.get(h)!.crime).filter((n) => n >= cfg.layers.scoring.low_conf_events), cfg.layers.scoring.winsor_low, cfg.layers.scoring.winsor_high);
  const ksiBreaks = classBreaks(hexIds.map((h) => hex.get(h)!.ksi).filter((n) => n >= 1), cfg.layers.scoring.winsor_low, cfg.layers.scoring.winsor_high);
  const lowN = cfg.layers.scoring.low_conf_events;
  const hexClass = (n: number, breaks: number[] | null) => (breaks === null ? CLASS_NA : n < lowN ? CLASS_LOW : classOf(n, breaks));
  await db.query(`DROP TABLE IF EXISTS stg.tl_hex; CREATE UNLOGGED TABLE stg.tl_hex (fid int, h3 text, n_crime int, n_ksi int, c_l01 int, c_l02 int, geom geometry(Polygon, 3857))`);
  for (let i = 0; i < hexIds.length; i += 2000) {
    const batch = hexIds.slice(i, i + 2000);
    await db.query(
      `INSERT INTO stg.tl_hex SELECT f, h, c, k, cc, kc, ST_Transform(ST_SetSRID(ST_GeomFromGeoJSON(g), 4326), 3857)
         FROM unnest($1::int[], $2::text[], $3::int[], $4::int[], $5::int[], $6::int[], $7::text[]) AS t(f, h, c, k, cc, kc, g)`,
      [
        batch.map((_, j) => i + j + 1),
        batch,
        batch.map((h) => hex.get(h)!.crime),
        batch.map((h) => hex.get(h)!.ksi),
        batch.map((h) => hexClass(hex.get(h)!.crime, crimeBreaks)),
        batch.map((h) => hexClass(hex.get(h)!.ksi, ksiBreaks)),
        batch.map((h) => {
          const ring = cellToBoundary(h, true);
          return JSON.stringify({ type: 'Polygon', coordinates: [ring] });
        }),
      ],
    );
  }

  // ---- CMHC rental zones (L14 is drawn at its own zone level, never subdivided) -----------------------
  const zones = await db.query<{ code: string; value: number | null }>(`SELECT code, value FROM stg.zones WHERE zone_unit = 'cmhc_zone' AND geom IS NOT NULL ORDER BY code`);
  const rentBreaks = classBreaks(zones.rows.filter((z) => z.value !== null).map((z) => z.value as number), 0, 1);
  await db.query(`DROP TABLE IF EXISTS stg.tl_cmhc_zone`);
  await db.query(
    `CREATE UNLOGGED TABLE stg.tl_cmhc_zone AS
     SELECT row_number() OVER (ORDER BY z.code)::int AS fid, z.code AS id, z.name, z.value::int AS rent,
            CASE WHEN z.value IS NULL OR $1::float8[] IS NULL THEN ${CLASS_NA}
                 ELSE (SELECT count(*) FROM unnest(($1::float8[])[2:5]) b WHERE z.value > b)::int END AS c_l14,
            ST_Transform(z.geom, 3857) AS geom
       FROM stg.zones z WHERE z.zone_unit = 'cmhc_zone' AND z.geom IS NOT NULL`,
    [rentBreaks],
  );

  const areaCount = await writeArchive(
    db,
    path.join(outDir, 'areas.pmtiles'),
    [
      { name: 'district', table: 'stg.tl_district', minZoom: 8, maxZoom: 10 },
      { name: 'tor_nbhd', table: 'stg.tl_tor_nbhd', minZoom: 8, maxZoom: 14 },
      { name: 'mis_area', table: 'stg.tl_mis_area', minZoom: 8, maxZoom: 14 },
      { name: 'ct_area', table: 'stg.tl_ct_area', minZoom: 8, maxZoom: 14 },
      { name: 'peel_div', table: 'stg.tl_peel_div', minZoom: 8, maxZoom: 14 },
      { name: 'ct', table: 'stg.tl_ct', minZoom: 10, maxZoom: 14 },
      { name: 'hex', table: 'stg.tl_hex', minZoom: 12, maxZoom: 14 },
      { name: 'cmhc_zone', table: 'stg.tl_cmhc_zone', minZoom: 8, maxZoom: 14 },
    ],
    { name: 'GTA Atlas areas', attribution },
  );

  // ---- Points ------------------------------------------------------------------------------------
  await db.query(`DROP TABLE IF EXISTS stg.tl_points`);
  await db.query(
    `CREATE UNLOGGED TABLE stg.tl_points AS
     SELECT row_number() OVER (ORDER BY p.id)::int AS fid, p.id, p.type, p.name,
            CASE WHEN p.type = 'school' THEN (p.attrs->'eqao'->>'value')::float8 END AS eqao,
            CASE WHEN p.type IN ('school','private_school') THEN p.attrs->>'level' WHEN p.type = 'station' THEN p.attrs->>'mode'
                 WHEN p.type = 'cafe' THEN p.attrs->>'category' WHEN p.type = 'health_centre' THEN p.attrs->>'kind' END AS sub,
            CASE WHEN p.type = 'park' THEN (p.attrs->>'ha')::float8 END AS ha,
            ST_Transform(p.geom, 3857) AS geom
       FROM pois p
      WHERE p.version = $1 AND (p.type IN ('school','private_school','hospital','child_care','library','community_centre','grocery','permit',
                                      'pharmacy','cafe','clinic','health_centre','park')
         OR (p.type = 'station' AND p.attrs->>'mode' IN ('subway','lrt','go','transitway')))`,
    [v],
  );
  const pointCount = await writeArchive(db, path.join(outDir, 'points.pmtiles'), [{ name: 'points', table: 'stg.tl_points', minZoom: 11, maxZoom: 14 }], { name: 'GTA Atlas points', attribution });

  // ---- Overlays (+ 150 m / 300 m bands around highways and rail) -----------------------------------
  await db.query(`DROP TABLE IF EXISTS stg.tl_overlays`);
  await db.query(
    `CREATE UNLOGGED TABLE stg.tl_overlays AS
     WITH src AS (
       SELECT o.id, o.type, o.label, o.geom FROM overlays o WHERE o.version = $1
       UNION ALL
       SELECT 'band300:' || o.type, o.type || '_band_300', 'Within 300 m of a ' || CASE WHEN o.type = 'highway' THEN 'highway' ELSE 'rail line' END,
              ST_Union(ST_Buffer(o.geom::geography, 300)::geometry) FROM overlays o WHERE o.version = $1 AND o.type IN ('highway','rail') GROUP BY o.type
       UNION ALL
       SELECT 'band150:' || o.type, o.type || '_band_150', 'Within 150 m of a ' || CASE WHEN o.type = 'highway' THEN 'highway' ELSE 'rail line' END,
              ST_Union(ST_Buffer(o.geom::geography, 150)::geometry) FROM overlays o WHERE o.version = $1 AND o.type IN ('highway','rail') GROUP BY o.type
       UNION ALL
       -- Phase 2 P2-5: active development applications as points; label = "type · address · status" for the tooltip.
       SELECT p.id, 'dev_app',
              concat_ws(' · ',
                CASE p.attrs->>'app_type' WHEN 'OZ' THEN 'Rezoning or official plan' WHEN 'SA' THEN 'Site plan' WHEN 'CD' THEN 'Condominium'
                  WHEN 'SB' THEN 'Subdivision' WHEN 'PL' THEN 'Part lot control'
                  ELSE coalesce(nullif(initcap(trim(p.attrs->>'app_type')), ''), 'Application') END,
                coalesce(nullif(initcap(trim(p.attrs->>'address')), ''),
                         nullif(initcap(trim(concat_ws(' ', p.attrs->>'num', p.attrs->>'street', p.attrs->>'stype', nullif(trim(p.attrs->>'sdir'), '')))), '')),
                nullif(trim(p.attrs->>'status'), '')),
              p.geom
         FROM pois p WHERE p.version = $1 AND p.type = 'dev_app')
     SELECT row_number() OVER (ORDER BY id)::int AS fid, id, type, label, ST_Transform(geom, 3857) AS geom FROM src`,
    [v],
  );
  const overlayCount = await writeArchive(db, path.join(outDir, 'overlays.pmtiles'), [{ name: 'overlays', table: 'stg.tl_overlays', minZoom: 8, maxZoom: 14 }], { name: 'GTA Atlas overlays', attribution });

  // ---- Heat grid: °C difference from the city mean, classed per city ---------------------------------
  await db.query(`DROP TABLE IF EXISTS stg.tl_heat`);
  await db.query(
    `CREATE UNLOGGED TABLE stg.tl_heat AS
     WITH cell AS (
       SELECT g.value, g.geom, a.city FROM stg.grid g
         JOIN areas a ON a.version = $1 AND a.unit = ANY($2::text[]) AND ST_Contains(a.geom, ST_Centroid(g.geom))),
     mean AS (SELECT city, avg(value) AS m FROM cell GROUP BY city)
     SELECT row_number() OVER (ORDER BY ST_XMin(c.geom), ST_YMin(c.geom))::int AS fid, c.city, round((c.value - mean.m)::numeric, 1)::float8 AS d,
            ST_Transform(c.geom, 3857) AS geom
       FROM cell c JOIN mean ON mean.city = c.city`,
    [v, [...MAIN_UNITS]],
  );
  for (const city of CITIES) {
    const r = await db.query<{ d: number }>(`SELECT d FROM stg.tl_heat WHERE city = $1`, [city]);
    const breaks = classBreaks(r.rows.map((x) => x.d), cfg.layers.scoring.winsor_low, cfg.layers.scoring.winsor_high);
    if (breaks) {
      await db.query(`ALTER TABLE stg.tl_heat ADD COLUMN IF NOT EXISTS c int`);
      await db.query(`UPDATE stg.tl_heat SET c = (SELECT count(*) FROM unnest(($2::float8[])[2:5]) b WHERE d > b) WHERE city = $1`, [city, breaks]);
    }
  }
  const heatCount = await writeArchive(db, path.join(outDir, 'heat.pmtiles'), [{ name: 'heat', table: 'stg.tl_heat', minZoom: 11, maxZoom: 14 }], { name: 'GTA Atlas heat', attribution: 'Landsat imagery courtesy of the U.S. Geological Survey' });

  return {
    areas: `areas.pmtiles (${areaCount} tiles)`,
    points: `points.pmtiles (${pointCount} tiles)`,
    overlays: `overlays.pmtiles (${overlayCount} tiles)`,
    heat: `heat.pmtiles (${heatCount} tiles)`,
  };
}
