/**
 * Geocoder adapters (docs/DECISIONS.md D-112). Each returns raw candidates; the search service filters them to the
 * two cities and attaches the area. A thrown GeocoderUnavailable means "down or rate limited" (E-20).
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { Config } from '../../config.js';

export interface GeoCandidate {
  type: 'address' | 'postal_code';
  label: string;
  sublabel: string;
  lat: number;
  lng: number;
}

export interface Geocoder {
  readonly name: 'photon' | 'nominatim' | 'none' | 'fixture';
  search(query: string): Promise<GeoCandidate[]>;
}

export class GeocoderUnavailable extends Error {}

const BBOX = { minLng: -79.82, minLat: 43.47, maxLng: -79.11, maxLat: 43.86 }; // Toronto + Mississauga
const USER_AGENT = 'GTA-Atlas/1.0 (+https://atlas.zilpelwar.com/about)';

async function getJson(url: string, timeoutMs: number): Promise<unknown> {
  let res: Response;
  try {
    res = await fetch(url, { headers: { 'user-agent': USER_AGENT, accept: 'application/json' }, signal: AbortSignal.timeout(timeoutMs) });
  } catch {
    throw new GeocoderUnavailable('geocoder request failed');
  }
  if (!res.ok) throw new GeocoderUnavailable(`geocoder returned ${res.status}`);
  try {
    return await res.json();
  } catch {
    throw new GeocoderUnavailable('geocoder returned invalid JSON');
  }
}

const POSTAL = /^[A-Z]\d[A-Z] ?\d[A-Z]\d$/i;

function photon(cfg: Config): Geocoder {
  return {
    name: 'photon',
    async search(q) {
      const u = new URL(cfg.GEOCODER_URL);
      u.searchParams.set('q', q);
      u.searchParams.set('limit', '8');
      u.searchParams.set('lang', 'en');
      u.searchParams.set('bbox', `${BBOX.minLng},${BBOX.minLat},${BBOX.maxLng},${BBOX.maxLat}`);
      const json = (await getJson(u.toString(), cfg.GEOCODER_TIMEOUT_MS)) as { features?: unknown[] };
      const out: GeoCandidate[] = [];
      for (const f of json.features ?? []) {
        const ft = f as { geometry?: { coordinates?: [number, number] }; properties?: Record<string, string> };
        const c = ft.geometry?.coordinates;
        const p = ft.properties ?? {};
        if (!c || typeof c[0] !== 'number' || typeof c[1] !== 'number') continue;
        if (p.countrycode && p.countrycode !== 'CA') continue;
        const isPostal = POSTAL.test(q) && (p.type === 'postcode' || !p.street);
        const street = [p.housenumber, p.street].filter(Boolean).join(' ');
        const label = isPostal ? q.toUpperCase().replace(/^(\w{3}) ?(\w{3})$/, '$1 $2') : street || p.name || '';
        if (!label) continue;
        out.push({ type: isPostal ? 'postal_code' : 'address', label, sublabel: isPostal ? 'Approximate location from postal code' : p.city ?? p.district ?? '', lat: c[1], lng: c[0] });
      }
      return out;
    },
  };
}

function nominatim(cfg: Config): Geocoder {
  return {
    name: 'nominatim',
    async search(q) {
      const u = new URL(cfg.GEOCODER_URL);
      u.searchParams.set('q', q);
      u.searchParams.set('format', 'jsonv2');
      u.searchParams.set('addressdetails', '1');
      u.searchParams.set('countrycodes', 'ca');
      u.searchParams.set('bounded', '1');
      u.searchParams.set('limit', '8');
      u.searchParams.set('viewbox', `${BBOX.minLng},${BBOX.maxLat},${BBOX.maxLng},${BBOX.minLat}`);
      const json = (await getJson(u.toString(), cfg.GEOCODER_TIMEOUT_MS)) as unknown[];
      if (!Array.isArray(json)) return [];
      return json.flatMap((r) => {
        const x = r as { lat?: string; lon?: string; display_name?: string; address?: Record<string, string> };
        const lat = Number(x.lat);
        const lng = Number(x.lon);
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) return [];
        const a = x.address ?? {};
        const isPostal = POSTAL.test(q);
        const street = [a.house_number, a.road].filter(Boolean).join(' ');
        return [{ type: isPostal ? ('postal_code' as const) : ('address' as const), label: isPostal ? q.toUpperCase() : street || (x.display_name ?? '').split(',')[0] || q,
          sublabel: isPostal ? 'Approximate location from postal code' : a.city ?? a.town ?? '', lat, lng }];
      });
    },
  };
}

function fixture(cfg: Config): Geocoder {
  let table: Record<string, GeoCandidate[] | 'unavailable'> | null = null;
  return {
    name: 'fixture',
    async search(q) {
      table ??= JSON.parse(readFileSync(path.join(cfg.FIXTURES_DIR, 'geocoder.json'), 'utf8')) as Record<string, GeoCandidate[] | 'unavailable'>;
      const hit = table[q.toLowerCase()];
      if (hit === 'unavailable') throw new GeocoderUnavailable('fixture outage');
      return Array.isArray(hit) ? hit : [];
    },
  };
}

export function createGeocoder(cfg: Config): Geocoder {
  switch (cfg.GEOCODER) {
    case 'photon':
      return photon(cfg);
    case 'nominatim':
      return nominatim(cfg);
    case 'fixture':
      return fixture(cfg);
    default:
      return { name: 'none', search: async () => [] };
  }
}
