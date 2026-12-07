/**
 * Validate + normalize stages (SPEC.md §10.2–3): parse one source file into typed rows, validating each row with
 * zod. Rows that fail validation are counted and dropped; a source whose valid rows fall below min_rows fails.
 */
import { readFile } from 'node:fs/promises';
import { parse as parseCsv } from 'csv-parse/sync';
import { z } from 'zod';
import type { SourceConfig } from '../config.js';
import { parseSourceNumber } from '../util.js';
import { parseProfileXlsx } from './xlsx-profile.js';
import { parseGeotiffGrid } from './geotiff.js';
import { parseOverpass } from './overpass.js';

export type Geometry = { type: string; coordinates: unknown };

export interface BoundaryRow { unit: string; city: string | null; code: string; name: string; geometry: Geometry }
export interface CensusRow { unit: string; code: string; key: string; value: number | null; suppressed: boolean }
export interface IncidentRow { kind: string; category: string; year: number; lng: number; lat: number; areaCode: string | null }
export interface PoiRow { type: string; id: string; name: string; lng: number; lat: number; attrs: Record<string, unknown> }
export interface ShapeRow { type: string; id: string; name: string; geometry: Geometry; attrs: Record<string, unknown> }
export interface ZoneRow { zoneUnit: string; code: string; name: string; value: number | null; year: string; attrs: Record<string, unknown>; geometry: Geometry | null }
export interface GridRow { x0: number; y0: number; x1: number; y1: number; value: number }

export interface Parsed {
  boundaries: BoundaryRow[];
  census: CensusRow[];
  incidents: IncidentRow[];
  pois: PoiRow[];
  parks: ShapeRow[];
  overlays: ShapeRow[];
  coverage: ShapeRow[];
  zones: ZoneRow[];
  grid: GridRow[];
  rows: number;
  invalid: number;
  /** Point coordinates are in this projected SRID (e.g. 2019, NAD27 MTM zone 10); staging transforms them to 4326. */
  pointSrid?: number;
}

/** Census key spec over one row: a column, a sum ("A + B") or a share ("A / B * 100"). Null if any input is missing. */
export function evalSpec(row: Record<string, unknown>, spec: string): number | null {
  const num = (col: string): number | null => {
    const v = row[col.trim()];
    if (v === null || v === undefined || v === '') return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  };
  const share = /^(.+?)\s*\/\s*(.+?)\s*\*\s*100$/.exec(spec);
  if (share) {
    const a = num(share[1]!);
    const b = num(share[2]!);
    return a === null || !b ? null : Math.round((a / b) * 1000) / 10;
  }
  const parts = spec.split('+').map((c) => num(c));
  return parts.some((x) => x === null) ? null : parts.reduce<number>((t, x) => t + (x ?? 0), 0);
}

export function emptyParsed(): Parsed {
  return { boundaries: [], census: [], incidents: [], pois: [], parks: [], overlays: [], coverage: [], zones: [], grid: [], rows: 0, invalid: 0 };
}

const lng = z.number().min(-80.5).max(-78.3);
const lat = z.number().min(43.2).max(44.6);
// MTM zone 10 easting/northing around the GTA (for sources published in projected coordinates).
const mtmX = z.number().min(250_000).max(400_000);
const mtmY = z.number().min(4_780_000).max(4_920_000);
const geometrySchema = z.object({
  type: z.enum(['Point', 'MultiPoint', 'LineString', 'MultiLineString', 'Polygon', 'MultiPolygon']),
  coordinates: z.array(z.unknown()).min(1),
});

/** UTF-8, else Windows-1252 (some Ontario CSVs, e.g. private school contacts, are not UTF-8). */
export function decodeText(buf: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buf);
  } catch {
    return new TextDecoder('windows-1252').decode(buf);
  }
}

export function readCsv(text: string): Record<string, string>[] {
  // Line endings are normalised first: the City of Toronto's datastore dumps end the header with CRLF and every
  // other row with LF, and csv-parse takes the delimiter from the first line (so the file read as one row).
  return parseCsv(text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n'), { columns: true, skip_empty_lines: true, relax_column_count: true, trim: true }) as Record<string, string>[];
}

/** Centre of the bounding box of a Polygon / MultiPolygon's outer ring(s), rounded to 6 decimals. */
export function polygonCentre(coords: unknown[]): [number, number] | null {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const visit = (c: unknown): void => {
    if (Array.isArray(c) && typeof c[0] === 'number' && typeof c[1] === 'number') {
      minX = Math.min(minX, c[0]); maxX = Math.max(maxX, c[0]); minY = Math.min(minY, c[1]); maxY = Math.max(maxY, c[1]);
    } else if (Array.isArray(c)) c.forEach(visit);
  };
  visit(coords);
  if (!Number.isFinite(minX)) return null;
  return [Math.round(((minX + maxX) / 2) * 1e6) / 1e6, Math.round(((minY + maxY) / 2) * 1e6) / 1e6];
}

/**
 * A GeoJSON FeatureCollection of points (e.g. an ArcGIS query with f=geojson) read as table rows: the properties,
 * plus `lat` and `lng` from the point. Lets a point source switch between a CSV fixture and a GeoJSON live URL.
 */
function pointRows(json: unknown): Record<string, string>[] {
  const features = (json as { features?: { properties?: Record<string, unknown>; geometry?: { type?: string; coordinates?: unknown[] } }[] }).features;
  if (!Array.isArray(features)) throw new Error('JSON file is not a GeoJSON FeatureCollection');
  return features.map((f) => {
    const row: Record<string, string> = {};
    for (const [k, v] of Object.entries(f.properties ?? {})) {
      // ArcGIS date fields arrive as epoch milliseconds: keep them as ISO dates so year parsing works.
      if (typeof v === 'number' && /date/i.test(k) && Math.abs(v) >= 1e11) row[k] = new Date(v).toISOString().slice(0, 10);
      else row[k] = v === null || v === undefined ? '' : String(v);
    }
    if (f.geometry?.type === 'Point' && Array.isArray(f.geometry.coordinates)) {
      row.lng ??= String(f.geometry.coordinates[0]);
      row.lat ??= String(f.geometry.coordinates[1]);
    } else if (f.geometry && /Polygon$/.test(f.geometry.type ?? '') && Array.isArray(f.geometry.coordinates)) {
      // Parcels (e.g. development applications) become a point at the centre of their outer ring's bounding box.
      const c = polygonCentre(f.geometry.coordinates);
      if (c) {
        row.lng ??= String(c[0]);
        row.lat ??= String(c[1]);
      }
    }
    return row;
  });
}

/** CSV rows whose point is a GeoJSON string in a `geometry` column (City of Toronto datastore dumps) get lat/lng. */
function withPointColumns(rows: Record<string, string>[]): Record<string, string>[] {
  for (const r of rows) {
    if (r.lat !== undefined || !r.geometry?.startsWith('{')) continue;
    try {
      const g = JSON.parse(r.geometry) as { type?: string; coordinates?: number[] };
      if (g.type === 'Point' && g.coordinates) {
        r.lng = String(g.coordinates[0]);
        r.lat = String(g.coordinates[1]);
      }
    } catch {
      // not a geometry: leave the row as it is
    }
  }
  return rows;
}

/** Some publishers ship a table as XLSX only (e.g. Ontario school data): read its first sheet as CSV-like rows. */
export async function readTable(file: string): Promise<Record<string, string>[]> {
  const buf = await readFile(file);
  const head = buf.subarray(0, 64).toString('utf8').trimStart();
  if (head.startsWith('{')) return pointRows(JSON.parse(buf.toString('utf8')) as unknown);
  if (!(buf[0] === 0x50 && buf[1] === 0x4b)) return withPointColumns(readCsv(decodeText(buf)));
  const { default: ExcelJS } = await import('exceljs');
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf as unknown as ArrayBuffer);
  const ws = wb.worksheets[0];
  if (!ws) return [];
  const text = (v: unknown): string => {
    if (v === null || v === undefined) return '';
    if (v instanceof Date) return v.toISOString();
    if (typeof v === 'object' && 'result' in (v as object)) return String((v as { result: unknown }).result ?? '');
    if (typeof v === 'object' && 'richText' in (v as object)) return (v as { richText: { text: string }[] }).richText.map((t) => t.text).join('');
    return String(v).trim();
  };
  let header: string[] | null = null;
  const out: Record<string, string>[] = [];
  ws.eachRow({ includeEmpty: false }, (row) => {
    const vals = (row.values as unknown[]).slice(1).map(text);
    if (!header) {
      header = vals;
      return;
    }
    const rec: Record<string, string> = {};
    header.forEach((h, i) => (rec[h] = vals[i] ?? ''));
    out.push(rec);
  });
  return out;
}

/** A row's value for a field spec; "A|B" takes the first column present (a fixture and a live file may name it differently). */
function cell<T>(row: Record<string, T>, spec: string): T | undefined {
  for (const col of spec.split('|')) if (row[col] !== undefined && row[col] !== null && row[col] !== '') return row[col];
  return undefined;
}

function field(source: SourceConfig, key: string): string {
  return source.fields[key] ?? key;
}

function passesFilter(source: SourceConfig, row: Record<string, unknown>, now = new Date()): boolean {
  if (source.filter && !Object.entries(source.filter).every(([col, allowed]) => allowed.includes(String(row[col] ?? '')))) return false;
  // exclude: drop rows whose (trimmed) value is listed, e.g. closed development applications.
  if (source.exclude && Object.entries(source.exclude).some(([col, banned]) => banned.includes(String(row[col] ?? '').trim()))) return false;
  if (source.positive && !source.positive.every((col) => Number(row[col]) > 0)) return false;
  // recent: keep rows dated within the last N years (the column holds an ISO date or a year).
  if (source.recent) {
    const y = yearOf(row[source.recent.field]);
    if (y === null || y < now.getUTCFullYear() - source.recent.years) return false;
  }
  return true;
}

function yearOf(raw: unknown): number | null {
  const m = /(\d{4})/.exec(String(raw ?? ''));
  return m ? Number(m[1]) : null;
}

interface Feature { properties: Record<string, unknown> | null; geometry: unknown }

async function readFeatures(file: string): Promise<Feature[]> {
  const json = JSON.parse(await readFile(file, 'utf8')) as { type?: string; features?: Feature[] };
  if (!Array.isArray(json.features)) throw new Error('not a GeoJSON FeatureCollection');
  return json.features;
}

export async function parseSource(source: SourceConfig, file: string): Promise<Parsed> {
  const out = emptyParsed();
  if (source.xy_srid) out.pointSrid = source.xy_srid;
  const bad = () => {
    out.invalid++;
  };

  switch (source.format) {
    case 'overpass': {
      const osm = await parseOverpass(file);
      Object.assign(out, { pois: osm.pois, overlays: osm.overlays, parks: osm.parks });
      out.rows = osm.pois.length + osm.overlays.length + osm.parks.length;
      out.invalid = osm.invalid;
      return out;
    }
    case 'geotiff': {
      out.grid = await parseGeotiffGrid(file);
      out.rows = out.grid.length;
      return out;
    }
    case 'xlsx_profile': {
      out.census = await parseProfileXlsx(file, source.unit ?? 'tor_nbhd');
      out.rows = out.census.length;
      return out;
    }
    case 'arcgis_census': {
      // ArcGIS FeatureServer query (f=json): one row per area, census values in coded columns.
      const json = JSON.parse(await readFile(file, 'utf8')) as { features?: { attributes: Record<string, unknown> }[]; error?: { message?: string } };
      if (!Array.isArray(json.features)) throw new Error(`not an ArcGIS query response${json.error?.message ? `: ${json.error.message}` : ''}`);
      const unit = source.unit === 'tor_nbhd' || source.unit === 'ct' ? source.unit : 'mis_area';
      const num = (row: Record<string, unknown>, col: string): number | null => {
        const v = row[col.trim()];
        if (v === null || v === undefined || v === '') return null;
        const n = Number(v);
        return Number.isFinite(n) ? n : null;
      };
      const evaluate = (row: Record<string, unknown>, spec: string): number | null => {
        const share = /^(.+?)\s*\/\s*(.+?)\s*\*\s*100$/.exec(spec);
        if (share) {
          const a = num(row, share[1]!);
          const b = num(row, share[2]!);
          return a === null || !b ? null : Math.round((a / b) * 1000) / 10;
        }
        const parts = spec.split('+').map((c) => num(row, c));
        return parts.some((x) => x === null) ? null : parts.reduce<number>((t, x) => t + (x ?? 0), 0);
      };
      for (const f of json.features) {
        const row = f.attributes ?? {};
        if (!passesFilter(source, row)) continue;
        const code = String(row[field(source, 'code')] ?? '').trim();
        if (!code) {
          bad();
          continue;
        }
        const pop = num(row, source.census_keys?.pop_total ?? 'AG');
        if (!pop) continue; // employment areas with no residents: leave their census values unpublished
        for (const [key, spec] of Object.entries(source.census_keys ?? {})) {
          const value = evaluate(row, spec);
          out.census.push({ unit, code, key, value, suppressed: false });
        }
      }
      out.rows = out.census.length;
      return out;
    }
    case 'statcan_sdmx': {
      // Statistics Canada census profile API (SDMX CSV, DF_CT): one row per tract x characteristic. An empty
      // OBS_VALUE is a value StatCan suppressed or did not publish: stored as suppressed, never 0 (E-07).
      const rows = await readTable(file);
      const prefixes = source.ct_prefixes ?? [];
      const units = source.census_units ?? ['ct'];
      const byCt = new Map<string, Record<string, string>>();
      for (const r of rows) {
        const ct = (r.ALT_GEO_CODE ?? '').trim();
        const ch = (r.CHARACTERISTIC ?? '').trim();
        if (!/^\d{7}\.\d{2}$/.test(ct) || !/^\d+$/.test(ch)) {
          bad();
          continue;
        }
        if (prefixes.length && !prefixes.some((p) => ct.startsWith(p))) continue;
        if (!byCt.has(ct)) byCt.set(ct, {});
        byCt.get(ct)![ch] = (r.OBS_VALUE ?? '').trim();
      }
      for (const [ct, row] of byCt) {
        for (const [key, spec] of Object.entries(source.census_keys ?? {})) {
          const value = evalSpec(row, spec);
          for (const unit of units) out.census.push({ unit, code: ct, key, value, suppressed: value === null });
        }
      }
      out.rows = out.census.length;
      return out;
    }
    case 'census_csv': {
      const rowSchema = z.object({ unit: z.enum(['tor_nbhd', 'mis_area', 'ct']), code: z.string().min(1).max(64), key: z.string().min(1).max(80), value: z.string().max(40) });
      for (const raw of readCsv(await readFile(file, 'utf8'))) {
        const r = rowSchema.safeParse(raw);
        if (!r.success) {
          bad();
          continue;
        }
        const n = parseSourceNumber(r.data.value);
        out.census.push({ unit: r.data.unit, code: r.data.code, key: r.data.key, value: n.value, suppressed: n.suppressed });
      }
      out.rows = out.census.length;
      return out;
    }
    case 'csv': {
      const rows = await readTable(file);
      for (const raw of rows) {
        if (!passesFilter(source, raw)) continue;
        if (source.role === 'incidents') {
          const y = yearOf(cell(raw, field(source, 'year')));
          const p = z.object({ lng, lat }).safeParse({ lng: Number(cell(raw, field(source, 'lng'))), lat: Number(cell(raw, field(source, 'lat'))) });
          if (!p.success || y === null) {
            bad();
            continue;
          }
          const code = source.fields.area_code ? String(raw[source.fields.area_code] ?? '').trim() : '';
          out.incidents.push({ kind: source.kind ?? 'crime', category: String(cell(raw, field(source, 'category')) ?? ''), year: y, lng: p.data.lng, lat: p.data.lat, areaCode: /^\d{1,3}$/.test(code) ? code.padStart(3, '0') : null });
        } else if (source.role === 'pois') {
          const p = z.object({ lng: source.xy_srid ? mtmX : lng, lat: source.xy_srid ? mtmY : lat, id: z.string().min(1).max(80), name: z.string().max(200) }).safeParse({
            lng: Number(cell(raw, field(source, 'lng'))),
            lat: Number(cell(raw, field(source, 'lat'))),
            id: String(cell(raw, field(source, 'id')) ?? '').trim(),
            name: String(cell(raw, field(source, 'name')) ?? '').trim(),
          });
          if (!p.success) {
            bad();
            continue;
          }
          const attrs: Record<string, unknown> = {};
          for (const [k, col] of Object.entries(source.fields)) {
            if (['id', 'name', 'lat', 'lng'].includes(k)) continue;
            const v = cell(raw, col);
            attrs[k] = typeof v === 'string' ? v.trim().slice(0, 300) || null : (v ?? null);
          }
          out.pois.push({ type: source.poi_type ?? 'poi', id: `${source.id}:${p.data.id}`, name: p.data.name || (source.poi_type ?? 'Unnamed'), lng: p.data.lng, lat: p.data.lat, attrs });
        } else if (source.role === 'zones') {
          const code = String(cell(raw, field(source, 'code')) ?? '').trim();
          if (!code) {
            bad();
            continue;
          }
          const v = parseSourceNumber(cell(raw, field(source, 'value')));
          out.zones.push({ zoneUnit: source.zone_unit ?? 'area', code, name: String(cell(raw, field(source, 'name')) ?? code), value: v.value, year: String(cell(raw, field(source, 'year')) ?? ''), attrs: { suppressed: v.suppressed }, geometry: null });
        } else {
          throw new Error(`csv format does not support role ${source.role}`);
        }
      }
      out.rows = out.incidents.length + out.pois.length + out.zones.length;
      return out;
    }
    case 'geojson': {
      const features = await readFeatures(file);
      for (const f of features) {
        const props = f.properties ?? {};
        if (!passesFilter(source, props)) continue;
        const g = geometrySchema.safeParse(f.geometry);
        if (!g.success) {
          bad();
          continue;
        }
        const geometry = g.data as Geometry;
        const get = (k: string) => cell(props, field(source, k));
        if (source.role === 'boundary') {
          const code = String(get('code') ?? '').trim();
          const name = String(get('name') ?? '').trim();
          if (!code || !name || !/Polygon/.test(geometry.type)) {
            bad();
            continue;
          }
          out.boundaries.push({ unit: source.unit ?? 'ct', city: source.city === 'by_location' ? null : (source.city ?? null), code, name, geometry });
        } else if (source.role === 'parks' || source.role === 'overlays' || source.role === 'coverage') {
          const id = String(get('id') ?? out.parks.length + out.overlays.length + out.coverage.length + 1);
          const attrs: Record<string, unknown> = {};
          for (const [k, col] of Object.entries(source.fields)) if (!['id', 'label', 'name'].includes(k)) attrs[k] = cell(props, col) ?? null;
          const row: ShapeRow = { type: source.overlay_type ?? source.role, id: `${source.id}:${id}`, name: String(get('label') ?? get('name') ?? source.name), geometry, attrs };
          if (source.role === 'parks') {
            if (!/Polygon/.test(geometry.type)) {
              bad();
              continue;
            }
            out.parks.push(row);
          } else if (source.role === 'coverage') {
            if (source.available_values) row.attrs.available = source.available_values.includes(String(row.attrs.authority ?? '')) ? 1 : 0;
            out.coverage.push(row);
          } else out.overlays.push(row);
        } else if (source.role === 'zones') {
          const code = String(get('code') ?? '').trim();
          if (!code) {
            bad();
            continue;
          }
          const v = parseSourceNumber(get('value'));
          const attrs: Record<string, unknown> = {};
          for (const [k, col] of Object.entries(source.fields)) if (!['code', 'name', 'value', 'year'].includes(k)) attrs[k] = parseSourceNumber(props[col]).value;
          out.zones.push({ zoneUnit: source.zone_unit ?? 'area', code, name: String(get('name') ?? code), value: v.value, year: String(get('year') ?? ''), attrs, geometry });
        } else if (source.role === 'pois') {
          if (geometry.type !== 'Point') {
            bad();
            continue;
          }
          const [x, y] = geometry.coordinates as [number, number];
          out.pois.push({ type: source.poi_type ?? 'poi', id: `${source.id}:${String(get('id') ?? out.pois.length)}`, name: String(get('name') ?? ''), lng: x, lat: y, attrs: {} });
        } else {
          throw new Error(`geojson format does not support role ${source.role}`);
        }
      }
      out.rows = out.boundaries.length + out.parks.length + out.overlays.length + out.coverage.length + out.zones.length + out.pois.length;
      return out;
    }
  }
}

export function mergeParsed(into: Parsed, from: Parsed): void {
  into.boundaries.push(...from.boundaries);
  into.census.push(...from.census);
  into.incidents.push(...from.incidents);
  into.pois.push(...from.pois);
  into.parks.push(...from.parks);
  into.overlays.push(...from.overlays);
  into.coverage.push(...from.coverage);
  into.zones.push(...from.zones);
  into.grid.push(...from.grid);
}
