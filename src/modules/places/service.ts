/**
 * One map point's details for the place card (D-183): GET /places/:id. Only point types the map draws are served,
 * and only whitelisted attributes leave the database, mapped to stable keys the client labels in its own language.
 */
import type { Queryable } from '../../db/pool.js';
import { AppError } from '../../lib/errors.js';
import { getLive } from '../meta/live.js';
import { boardLookupUrl } from '../nearby/service.js';

/** Point types drawn on the map (layer points and the development applications overlay). */
export const PLACE_TYPES = ['school', 'private_school', 'child_care', 'hospital', 'library', 'community_centre', 'grocery', 'station', 'permit', 'dev_app',
  'pharmacy', 'cafe', 'clinic', 'health_centre', 'park'] as const;

export type Fact = string | number | boolean | null;

export interface Place {
  id: string;
  type: (typeof PLACE_TYPES)[number];
  name: string;
  lat: number;
  lng: number;
  source: string;
  address: string | null;
  website: string | null;
  opening_hours: string | null;
  /** Type-specific facts; keys per type are listed in docs/API.md. Missing values are left out, never invented. */
  facts: Record<string, Fact>;
}

const str = (v: unknown, max = 300): string | null => {
  if (typeof v !== 'string' && typeof v !== 'number') return null;
  const s = String(v).replace(/\s+/g, ' ').trim();
  return s ? s.slice(0, max) : null;
};
const int = (v: unknown): number | null => {
  const s = str(v);
  return s !== null && /^\d+(\.\d+)?$/.test(s) ? Math.round(Number(s)) : null;
};
/** Only a plain http(s) URL is ever returned as a link. */
const url = (v: unknown): string | null => {
  const s = str(v, 400);
  return s && /^https?:\/\/[^\s"'<>@]+$/i.test(s) ? s : null;
};
const pct = (v: unknown): number | null => {
  const s = str(v);
  const m = s ? /^(\d+(\.\d+)?)%?$/.exec(s) : null;
  return m ? Number(m[1]) : null;
};

const DEV_TYPE: Record<string, string> = { OZ: 'rezoning', SA: 'site_plan', CD: 'condominium', SB: 'subdivision', PL: 'part_lot' };

function factsOf(type: Place['type'], a: Record<string, unknown>): Record<string, Fact> {
  const f: Record<string, Fact> = {};
  const put = (k: string, v: Fact) => {
    if (v !== null && v !== '') f[k] = v;
  };
  switch (type) {
    case 'school': {
      const e = (a.eqao ?? {}) as { value?: number | null; year?: string; status?: string };
      put('level', str(a.level));
      put('board', str(a.board));
      put('board_type', str(a.board_type)?.replace(/\s*board$/i, '').toLowerCase() ?? null);
      put('eqao', e.status === 'ok' && typeof e.value === 'number' ? e.value : null);
      put('eqao_year', str(e.year));
      for (const k of ['g3_reading', 'g3_writing', 'g3_math', 'g6_reading', 'g6_writing', 'g6_math', 'g9_math', 'osslt']) put(k, pct(a[k]));
      put('board_lookup_url', boardLookupUrl(str(a.board) ?? ''));
      break;
    }
    case 'private_school':
      put('level', str(a.level));
      put('program', str(a.program));
      put('offers_ossd', a.ossd === 'yes' ? true : a.ossd === 'no' ? false : null);
      break;
    case 'child_care':
      put('spaces', int(a.spaces));
      break;
    case 'hospital':
    case 'health_centre':
      put('kind', str(a.kind, 120));
      break;
    case 'park': {
      const ha = typeof a.ha === 'number' ? a.ha : Number(str(a.ha));
      put('area_ha', Number.isFinite(ha) && ha > 0 ? Math.round(ha * 10) / 10 : null);
      break;
    }
    case 'station':
      put('mode', str(a.mode, 40));
      put('frequent', a.frequent === true || a.frequent === 'true' || a.frequent === '1' || a.frequent === 1 ? true : a.frequent === undefined ? null : false);
      break;
    case 'permit':
      put('units', int(a.units));
      put('year', int(str(a.year)?.match(/\d{4}/)?.[0]));
      break;
    case 'dev_app':
      put('application_type', DEV_TYPE[String(a.app_type ?? '').trim()] ?? str(a.app_type, 80));
      put('status', str(a.status, 80));
      put('submitted', str(a.submitted, 40));
      put('description', str(a.description, 600));
      break;
    default:
      if (type === 'cafe') {
        put('category', typeof a.category === 'string' && /^(cafe|restaurant|fast_food)$/.test(a.category) ? a.category : null);
        put('cuisine', str(a.cuisine, 80));
      }
      put('operator', str(a.operator, 120));
      put('wheelchair', typeof a.wheelchair === 'string' && /^(yes|no|limited)$/.test(a.wheelchair) ? a.wheelchair : null);
  }
  return f;
}

function addressOf(type: Place['type'], a: Record<string, unknown>): string | null {
  if (type === 'dev_app') {
    return str(a.address) ?? str([a.num, a.street, a.stype, a.sdir].map((x) => str(x) ?? '').filter(Boolean).join(' '));
  }
  const base = str(a.address);
  const pc = type === 'private_school' ? str(a.postal_code, 10) : null;
  return base && pc ? `${base}, ${pc}` : base;
}

export async function getPlace(db: Queryable, id: string): Promise<Place> {
  const live = await getLive(db);
  const r = await db.query<{ id: string; type: Place['type']; name: string; source_id: string; attrs: Record<string, unknown> | null; lat: number; lng: number }>(
    `SELECT id, type, name, source_id, attrs, ST_Y(geom) AS lat, ST_X(geom) AS lng
       FROM pois WHERE version = $1 AND id = $2 AND type = ANY($3::text[]) LIMIT 1`,
    [live.version, id, PLACE_TYPES],
  );
  const p = r.rows[0];
  if (!p) throw new AppError('NOT_FOUND', 'Place not found');
  const a = p.attrs ?? {};
  return {
    id: p.id,
    type: p.type,
    name: str(p.name, 200) ?? '',
    lat: Math.round(p.lat * 1e5) / 1e5,
    lng: Math.round(p.lng * 1e5) / 1e5,
    source: p.source_id,
    address: addressOf(p.type, a),
    website: url(a.website) ?? (p.type === 'dev_app' ? url(a.url) : null),
    opening_hours: str(a.opening_hours, 200),
    facts: factsOf(p.type, a),
  };
}
