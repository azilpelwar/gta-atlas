/** Load stage (SPEC.md §10.4): parsed rows → staging tables in schema `stg`, dropped and rebuilt each run. */
import type pg from 'pg';
import type { Parsed } from './sources/parse.js';
import { misAreaName, slugify } from './util.js';

const STAGING_DDL = `
DROP SCHEMA IF EXISTS stg CASCADE;
CREATE SCHEMA stg;
CREATE UNLOGGED TABLE stg.boundaries (source_id text, unit text, city text, code text, name text, slug text, boundary_version text, geom geometry(Geometry, 4326));
CREATE UNLOGGED TABLE stg.census (source_id text, unit text, area_id text, key text, value double precision, suppressed boolean);
CREATE UNLOGGED TABLE stg.incidents (source_id text, kind text, category text, year int, area_code text, geom geometry(Point, 4326));
CREATE UNLOGGED TABLE stg.pois (source_id text, type text, id text, name text, attrs jsonb, geom geometry(Point, 4326));
CREATE UNLOGGED TABLE stg.parks (source_id text, id text, name text, geom geometry(Geometry, 4326));
CREATE UNLOGGED TABLE stg.overlays (source_id text, type text, id text, label text, geom geometry(Geometry, 4326));
CREATE UNLOGGED TABLE stg.coverage (source_id text, id text, authority text, available boolean, geom geometry(Geometry, 4326));
CREATE UNLOGGED TABLE stg.zones (source_id text, zone_unit text, code text, name text, value double precision, year text, attrs jsonb, geom geometry(Geometry, 4326));
CREATE UNLOGGED TABLE stg.grid (value double precision, geom geometry(Polygon, 4326));
`;

export async function resetStaging(client: pg.ClientBase): Promise<void> {
  await client.query(STAGING_DDL);
}

async function insertBatched<T>(client: pg.ClientBase, rows: T[], size: number, sql: string, toColumns: (batch: T[]) => unknown[]): Promise<void> {
  for (let i = 0; i < rows.length; i += size) {
    const batch = rows.slice(i, i + size);
    await client.query(sql, toColumns(batch));
  }
}

export function censusAreaId(unit: string, code: string): string {
  if (unit === 'tor_nbhd') return `tor_nbhd_${code.padStart(3, '0')}`;
  if (unit === 'mis_area') return `mis_area_${slugify(misAreaName(code))}`;
  if (unit === 'ct_area') return `ct_area_${code}`;
  return `ct_${code}`;
}

export async function stageParsed(client: pg.ClientBase, sourceId: string, p: Parsed, boundaryVersion?: string): Promise<void> {
  await insertBatched(
    client,
    p.boundaries,
    500,
    `INSERT INTO stg.boundaries SELECT $1::text, u, c, code, name, slug, $2::text, ST_SetSRID(ST_GeomFromGeoJSON(g), 4326)
     FROM unnest($3::text[], $4::text[], $5::text[], $6::text[], $7::text[], $8::text[]) AS t(u, c, code, name, slug, g)`,
    (b) => [sourceId, boundaryVersion ?? sourceId, b.map((r) => r.unit), b.map((r) => r.city), b.map((r) => r.code), b.map((r) => (r.unit === 'mis_area' ? misAreaName(r.name) : r.name)), b.map((r) => slugify(r.unit === 'mis_area' ? misAreaName(r.name) : r.name)), b.map((r) => JSON.stringify(r.geometry))],
  );
  await insertBatched(
    client,
    p.census,
    20000,
    `INSERT INTO stg.census SELECT $1::text, u, a, k, v, s FROM unnest($2::text[], $3::text[], $4::text[], $5::float8[], $6::bool[]) AS t(u, a, k, v, s)`,
    (b) => [sourceId, b.map((r) => r.unit), b.map((r) => censusAreaId(r.unit, r.code)), b.map((r) => r.key), b.map((r) => r.value), b.map((r) => r.suppressed)],
  );
  await insertBatched(
    client,
    p.incidents,
    20000,
    `INSERT INTO stg.incidents SELECT $1::text, k, c, y, a, ST_SetSRID(ST_MakePoint(x, yy), 4326)
     FROM unnest($2::text[], $3::text[], $4::int[], $5::text[], $6::float8[], $7::float8[]) AS t(k, c, y, a, x, yy)`,
    (b) => [sourceId, b.map((r) => r.kind), b.map((r) => r.category), b.map((r) => r.year), b.map((r) => r.areaCode), b.map((r) => r.lng), b.map((r) => r.lat)],
  );
  await insertBatched(
    client,
    p.pois,
    10000,
    `INSERT INTO stg.pois SELECT $1::text, ty, id, n, a::jsonb, ST_Transform(ST_SetSRID(ST_MakePoint(x, y), $8::int), 4326)
     FROM unnest($2::text[], $3::text[], $4::text[], $5::text[], $6::float8[], $7::float8[]) AS t(ty, id, n, a, x, y)`,
    (b) => [sourceId, b.map((r) => r.type), b.map((r) => r.id), b.map((r) => r.name), b.map((r) => JSON.stringify(r.attrs)), b.map((r) => r.lng), b.map((r) => r.lat), p.pointSrid ?? 4326],
  );
  const shapes = async (table: 'parks' | 'overlays', rows: Parsed['parks']) =>
    insertBatched(
      client,
      rows,
      500,
      table === 'parks'
        ? `INSERT INTO stg.parks SELECT $1::text, id, n, ST_MakeValid(ST_SetSRID(ST_GeomFromGeoJSON(g), 4326)) FROM unnest($2::text[], $3::text[], $4::text[], $5::text[]) AS t(ty, id, n, g)`
        : `INSERT INTO stg.overlays SELECT $1::text, ty, id, n, ST_MakeValid(ST_SetSRID(ST_GeomFromGeoJSON(g), 4326)) FROM unnest($2::text[], $3::text[], $4::text[], $5::text[]) AS t(ty, id, n, g)`,
      (b) => [sourceId, b.map((r) => r.type), b.map((r) => r.id), b.map((r) => r.name), b.map((r) => JSON.stringify(r.geometry))],
    );
  await shapes('parks', p.parks);
  await shapes('overlays', p.overlays);
  await insertBatched(
    client,
    p.coverage,
    100,
    `INSERT INTO stg.coverage SELECT $1::text, id, au, av, ST_MakeValid(ST_SetSRID(ST_GeomFromGeoJSON(g), 4326))
     FROM unnest($2::text[], $3::text[], $4::bool[], $5::text[]) AS t(id, au, av, g)`,
    (b) => [sourceId, b.map((r) => r.id), b.map((r) => String(r.attrs.authority ?? '')), b.map((r) => Number(r.attrs.available ?? 1) === 1), b.map((r) => JSON.stringify(r.geometry))],
  );
  await insertBatched(
    client,
    p.zones,
    500,
    `INSERT INTO stg.zones SELECT $1::text, zu, c, n, v, y, a::jsonb, CASE WHEN g IS NULL THEN NULL ELSE ST_MakeValid(ST_SetSRID(ST_GeomFromGeoJSON(g), 4326)) END
     FROM unnest($2::text[], $3::text[], $4::text[], $5::float8[], $6::text[], $7::text[], $8::text[]) AS t(zu, c, n, v, y, a, g)`,
    (b) => [sourceId, b.map((r) => r.zoneUnit), b.map((r) => r.code), b.map((r) => r.name), b.map((r) => r.value), b.map((r) => r.year), b.map((r) => JSON.stringify(r.attrs)), b.map((r) => (r.geometry ? JSON.stringify(r.geometry) : null))],
  );
  await insertBatched(
    client,
    p.grid,
    20000,
    `INSERT INTO stg.grid SELECT v, ST_MakeEnvelope(x0, y0, x1, y1, 4326) FROM unnest($1::float8[], $2::float8[], $3::float8[], $4::float8[], $5::float8[]) AS t(v, x0, y0, x1, y1)`,
    (b) => [b.map((r) => r.value), b.map((r) => r.x0), b.map((r) => r.y0), b.map((r) => r.x1), b.map((r) => r.y1)],
  );
}

export async function indexStaging(client: pg.ClientBase): Promise<void> {
  await client.query(`
    CREATE INDEX ON stg.incidents USING gist (geom);
    CREATE INDEX ON stg.pois USING gist (geom);
    CREATE INDEX ON stg.parks USING gist (geom);
    CREATE INDEX ON stg.overlays USING gist (geom);
    CREATE INDEX ON stg.grid USING gist (geom);
    CREATE INDEX ON stg.census (area_id, key);
    ANALYZE stg.incidents; ANALYZE stg.pois; ANALYZE stg.census; ANALYZE stg.grid;
  `);
}
