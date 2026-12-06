/**
 * Ontario's licensed child care file (data.ontario.ca, monthly XLSX) has street addresses and postal codes but no
 * coordinates (D-159). This module reads the active sites in the configured municipalities and geocodes each one:
 * first the full street address, then the postal code alone (marked `precision: postal_code`). Results are cached in
 * raw/<source>/geocode-cache.json, so a monthly refresh only looks up sites that are new or whose address changed.
 */
import { readFile, writeFile } from 'node:fs/promises';
import ExcelJS from 'exceljs';

export interface AddressRow {
  id: string;
  name: string;
  street: string;
  city: string;
  postal: string;
  program: string;
}

export interface GeocodedRow extends AddressRow {
  lat: number | null;
  lng: number | null;
  precision: 'address' | 'postal_code' | 'none';
}

/** Lower-case, single-spaced: the cache key and the municipality match. */
export const norm = (s: string): string => s.toLowerCase().replace(/\s+/g, ' ').trim();

function cellText(v: ExcelJS.CellValue): string {
  if (v === null || v === undefined) return '';
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === 'object' && 'result' in (v as object)) return String((v as { result: unknown }).result ?? '');
  if (typeof v === 'object' && 'richText' in (v as object)) return (v as { richText: { text: string }[] }).richText.map((t) => t.text).join('');
  if (typeof v === 'object' && 'text' in (v as object)) return String((v as { text: unknown }).text ?? '');
  return String(v);
}

/**
 * Active sites in the given municipalities (the file's City column, e.g. "Mississauga", "Bowmanville").
 * Columns are found by header name, so a reordered file still reads.
 */
export async function readChildcareXlsx(file: string, municipalities: string[]): Promise<AddressRow[]> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(file);
  const ws = wb.worksheets[0];
  if (!ws) throw new Error('workbook has no sheets');
  let headerRow = 0;
  const col = new Map<string, number>();
  ws.eachRow((row, n) => {
    if (headerRow) return;
    const cells = (row.values as ExcelJS.CellValue[]).map(cellText);
    if (cells.some((c) => /licence number/i.test(c)) && cells.some((c) => /postal code/i.test(c))) {
      headerRow = n;
      cells.forEach((c, i) => col.set(norm(c), i));
    }
  });
  if (!headerRow) throw new Error('no header row with "Licence Number" and "Postal Code"');
  const pick = (cells: string[], ...names: string[]) => {
    for (const n of names) {
      const i = col.get(norm(n));
      if (i !== undefined) return (cells[i] ?? '').trim();
    }
    return '';
  };
  const wanted = new Set(municipalities.map(norm));
  const out: AddressRow[] = [];
  ws.eachRow((row, n) => {
    if (n <= headerRow) return;
    const cells = (row.values as ExcelJS.CellValue[]).map(cellText);
    const status = pick(cells, 'Licence Status');
    const city = pick(cells, 'City');
    if (!/^active/i.test(status) || !wanted.has(norm(city))) return;
    const id = pick(cells, 'Licence Number');
    const name = pick(cells, 'Child Care Site Name', 'Child Care Centre Name');
    const street = [pick(cells, 'Street Number'), pick(cells, 'Street Name'), pick(cells, 'Street Type')].filter(Boolean).join(' ');
    const postal = pick(cells, 'Postal Code').toUpperCase().replace(/^([A-Z]\d[A-Z])\s*(\d[A-Z]\d)$/, '$1 $2');
    if (!id || !name) return;
    out.push({ id, name, street, city, postal, program: pick(cells, 'Program Type Desc', 'Program Type') });
  });
  return out;
}

export interface GeocodeHit {
  lat: number;
  lng: number;
}

export interface GeocodeOptions {
  /** Photon-compatible endpoint (GEOCODER_URL), e.g. https://photon.komoot.io/api */
  url: string;
  /** Pause between lookups that are not in the cache (the public Photon server asks for fair use). */
  delayMs: number;
  /** Accept only points inside this box (the GTA). */
  box: { min_lat: number; max_lat: number; min_lng: number; max_lng: number };
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  log?: { info: (msg: string, data?: Record<string, unknown>) => void };
}

type Cache = Record<string, GeocodeHit | null>;

export async function loadCache(file: string): Promise<Cache> {
  try {
    return JSON.parse(await readFile(file, 'utf8')) as Cache;
  } catch {
    return {};
  }
}

/** One Photon lookup; null when nothing inside the box comes back. Throws on HTTP errors so the caller can retry. */
export async function photonLookup(q: string, opts: GeocodeOptions): Promise<GeocodeHit | null> {
  const u = new URL(opts.url);
  u.searchParams.set('q', q);
  u.searchParams.set('limit', '3');
  u.searchParams.set('lat', '43.7');
  u.searchParams.set('lon', '-79.5');
  const res = await (opts.fetchImpl ?? fetch)(u.toString(), { headers: { 'user-agent': 'GTA-Atlas-pipeline/1.0' }, signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new Error(`geocoder returned ${res.status}`);
  const json = (await res.json()) as { features?: { geometry?: { coordinates?: number[] } }[] };
  for (const f of json.features ?? []) {
    const [lng, lat] = f.geometry?.coordinates ?? [];
    if (typeof lng !== 'number' || typeof lat !== 'number') continue;
    if (lat < opts.box.min_lat || lat > opts.box.max_lat || lng < opts.box.min_lng || lng > opts.box.max_lng) continue;
    return { lat: Math.round(lat * 1e6) / 1e6, lng: Math.round(lng * 1e6) / 1e6 };
  }
  return null;
}

/**
 * Geocode every row: street address first, postal code second. Cached answers (including "not found") are reused;
 * the cache is written back after every new lookup so an interrupted run keeps its progress.
 */
export async function geocodeRows(rows: AddressRow[], cacheFile: string, opts: GeocodeOptions, lookup = photonLookup): Promise<GeocodedRow[]> {
  const cache = await loadCache(cacheFile);
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  let fresh = 0;
  const get = async (q: string): Promise<GeocodeHit | null> => {
    const key = norm(q);
    if (key in cache) return cache[key] ?? null;
    if (fresh > 0) await sleep(opts.delayMs);
    fresh++;
    const hit = await lookup(q, opts);
    cache[key] = hit;
    await writeFile(cacheFile, JSON.stringify(cache));
    return hit;
  };
  const out: GeocodedRow[] = [];
  for (const r of rows) {
    let hit = r.street ? await get(`${r.street}, ${r.city}, Ontario ${r.postal}`.trim()) : null;
    let precision: GeocodedRow['precision'] = hit ? 'address' : 'none';
    if (!hit && r.postal) {
      hit = await get(`${r.postal}, Ontario`);
      if (hit) precision = 'postal_code';
    }
    out.push({ ...r, lat: hit?.lat ?? null, lng: hit?.lng ?? null, precision });
  }
  opts.log?.info('geocoded addresses', { rows: rows.length, new_lookups: fresh, address: out.filter((r) => r.precision === 'address').length, postal_code: out.filter((r) => r.precision === 'postal_code').length, none: out.filter((r) => r.precision === 'none').length });
  return out;
}

/** CSV the generic point reader understands (id, name, lat, lng plus attributes). Rows without a point are kept
 *  with empty coordinates; validation drops and counts them. */
export function geocodedCsv(rows: GeocodedRow[]): string {
  const header = ['id', 'name', 'address', 'city', 'postal_code', 'program', 'precision', 'lat', 'lng'];
  const q = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = [header.join(',')];
  for (const r of rows) lines.push([r.id, r.name, r.street, r.city, r.postal, r.program, r.precision, r.lat ?? '', r.lng ?? ''].map(q).join(','));
  return lines.join('\n') + '\n';
}
