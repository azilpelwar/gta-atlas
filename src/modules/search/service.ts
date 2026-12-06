import { createHash } from 'node:crypto';
import type { Queryable } from '../../db/pool.js';
import { getLive } from '../meta/live.js';
import { GeocoderUnavailable, type GeoCandidate, type Geocoder } from './geocoder.js';
import type { SearchResponse, SearchResult } from './schema.js';
import { MAIN_UNITS, areaKindLabel } from '../../lib/cities.js';

const MAX = 6;
const PO_BOX = /\b(p\.?\s*o\.?\s*box|post\s+office\s+box|postal\s+box|c\.?p\.?\s+\d+|rr\s*#?\s*\d+)\b/i;
const POSTAL = /^[A-Z]\d[A-Z] ?\d[A-Z]\d$/i;

/** Strip unit numbers so the geocoder sees a street address: "Unit 5, 10 Main St" and "5-10 Main St" → "10 Main St". */
export function stripUnit(q: string): string {
  return q
    .replace(/^(unit|apt\.?|apartment|suite|ste\.?|#)\s*[\w-]+\s*,?\s*/i, '')
    .replace(/,?\s*(unit|apt\.?|apartment|suite|ste\.?|#)\s*[\w-]+\s*$/i, '')
    .replace(/^\d+[a-z]?\s*-\s*(\d+)/i, '$1')
    .trim();
}

function escapeLike(s: string): string {
  return s.replace(/[\\%_]/g, (c) => `\\${c}`);
}

export async function search(db: Queryable, geocoder: Geocoder, q: string, cacheTtlHours: number): Promise<SearchResponse> {
  const live = await getLive(db);
  // Area names, districts ("Etobicoke" finds its neighbourhoods) and tract numbers ("0577.12") all match (D-158).
  const areas = await db.query<{ id: string; name: string; unit: string; city: SearchResult['city']; district: string | null; lat: number; lng: number }>(
    `SELECT id, name, unit, city, district, ST_Y(centroid) AS lat, ST_X(centroid) AS lng FROM areas
      WHERE version = $1 AND unit = ANY($3::text[])
        AND (lower(name) LIKE '%' || $2 || '%' OR lower(coalesce(district, '')) LIKE $2 || '%' OR coalesce(tract, '') LIKE $2 || '%')
      ORDER BY (lower(name) LIKE $2 || '%') DESC, (lower(name) LIKE '%' || $2 || '%') DESC, length(name), name LIMIT ${MAX}`,
    [live.version, escapeLike(q.toLowerCase()), [...MAIN_UNITS]],
  );
  const results: SearchResult[] = areas.rows.map((a) => ({
    type: 'area', label: a.name, sublabel: a.district ? `${areaKindLabel(a.unit, a.city)} · ${a.district}` : areaKindLabel(a.unit, a.city), area_id: a.id, city: a.city,
    lat: round5(a.lat), lng: round5(a.lng), approximate: false,
  }));

  if (PO_BOX.test(q)) return { results, geocoder: 'skipped', notice: 'Not a physical address' };
  if (results.length >= MAX || geocoder.name === 'none') return { results, geocoder: 'skipped' };

  const gq = POSTAL.test(q) ? q.toUpperCase().replace(/^(\w{3}) ?(\w{3})$/, '$1 $2') : stripUnit(q);
  if (gq.length < 3) return { results, geocoder: 'skipped' };
  let candidates: GeoCandidate[];
  try {
    candidates = await cachedGeocode(db, geocoder, gq, cacheTtlHours);
  } catch (err) {
    if (err instanceof GeocoderUnavailable) return { results, geocoder: 'unavailable' };
    throw err;
  }
  if (candidates.length > 0) {
    // Keep only points inside a covered city, and attach the containing area (FR-03).
    const located = await db.query<{ i: number; area_id: string; city: SearchResult['city'] }>(
      `SELECT c.i, a.id AS area_id, a.city
         FROM unnest($2::float8[], $3::float8[]) WITH ORDINALITY AS c(lng, lat, i)
         JOIN areas a ON a.version = $1 AND a.unit = ANY($4::text[]) AND ST_Contains(a.geom, ST_SetSRID(ST_MakePoint(c.lng, c.lat), 4326))`,
      [live.version, candidates.map((c) => c.lng), candidates.map((c) => c.lat), [...MAIN_UNITS]],
    );
    const at = new Map(located.rows.map((r) => [Number(r.i) - 1, r]));
    const seen = new Set<string>();
    candidates.forEach((c, i) => {
      const hit = at.get(i);
      const key = `${c.label}|${c.sublabel}`.toLowerCase();
      if (!hit || seen.has(key) || results.length >= MAX) return;
      seen.add(key);
      results.push({ type: c.type, label: c.label, sublabel: c.sublabel, area_id: hit.area_id, city: hit.city, lat: round5(c.lat), lng: round5(c.lng), approximate: c.type === 'postal_code' });
    });
  }
  return { results, geocoder: 'ok' };
}

async function cachedGeocode(db: Queryable, geocoder: Geocoder, q: string, ttlHours: number): Promise<GeoCandidate[]> {
  const hash = createHash('sha256').update(`${geocoder.name}:${q.toLowerCase()}`).digest('hex');
  const hit = await db.query<{ results: GeoCandidate[] }>(
    `SELECT results FROM geocode_cache WHERE query_hash = $1 AND fetched_at > now() - make_interval(hours => $2)`,
    [hash, ttlHours],
  );
  if (hit.rows[0]) return hit.rows[0].results;
  const fresh = await geocoder.search(q);
  await db.query(
    `INSERT INTO geocode_cache (query_hash, results, fetched_at) VALUES ($1, $2, now())
     ON CONFLICT (query_hash) DO UPDATE SET results = EXCLUDED.results, fetched_at = EXCLUDED.fetched_at`,
    [hash, JSON.stringify(fresh)],
  );
  return fresh;
}

function round5(v: number): number {
  return Math.round(v * 1e5) / 1e5;
}
