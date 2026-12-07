import type { Queryable } from '../../db/pool.js';
import { AppError } from '../../lib/errors.js';
import { DEFAULT_COVERAGE, getLive } from '../meta/live.js';

interface Place { id: string; name: string; distance_m: number; lat: number; lng: number }
interface School { id: string; name: string; board: string; board_type: string; distance_m: number; lat: number; lng: number;
  eqao: { value: number | null; year: string; status: string }; board_lookup_url: string | null }
interface PrivateSchool { id: string; name: string; level: string; program: string; ossd: string | null; website: string | null;
  distance_m: number; lat: number; lng: number }

/** Private schools listed within this distance of the point (D-180). */
const PRIVATE_SCHOOL_RADIUS_M = 3000;

// Each board's own address lookup (FR-11). Owner-editable; see docs/DECISIONS.md D-122.
const BOARD_LOOKUP: [RegExp, string][] = [
  [/toronto\s*(district\s*school|dsb)|^tdsb/i, 'https://www.tdsb.on.ca/Find-your/School/By-Home-Address'],
  [/toronto\s*(catholic|cdsb)|^tcdsb/i, 'https://www.tcdsb.org/school-locator'],
  [/dufferin|dpcdsb/i, 'https://www.dpcdsb.org/'],
  [/^peel|pdsb/i, 'https://www.peelschools.org/'],
  [/viamonde/i, 'https://csviamonde.ca/'],
  [/monavenir|mon avenir/i, 'https://www.cscmonavenir.ca/'],
  [/durham\s*(catholic|cdsb)|^dcdsb/i, 'https://www.dcdsb.ca/our-schools/find-my-local-catholic-school/'],
  [/durham\s*(district\s*school|dsb)|^ddsb/i, 'https://www.ddsb.ca/schools/find-my-school/'],
];
export function boardLookupUrl(board: string): string | null {
  return BOARD_LOOKUP.find(([re]) => re.test(board))?.[1] ?? null;
}

const SINGLE: Record<string, { types: string[]; filter?: string }> = {
  hospital: { types: ['hospital'] },
  grocery: { types: ['grocery'] },
  park: { types: ['park'] },
  library: { types: ['library'] },
  community_centre: { types: ['community_centre'] },
  child_care: { types: ['child_care'] },
  rapid_transit: { types: ['station'], filter: `p.attrs->>'mode' IN ('subway','lrt','go','transitway')` },
  highway_onramp: { types: ['onramp'] },
};

export async function nearby(db: Queryable, lat: number, lng: number) {
  const box = DEFAULT_COVERAGE;
  if (lat < box.min_lat || lat > box.max_lat || lng < box.min_lng || lng > box.max_lng) {
    throw new AppError('OUT_OF_COVERAGE', 'This point is outside the area GTA Atlas covers');
  }
  const live = await getLive(db);
  const v = live.version;
  const pt = `ST_SetSRID(ST_MakePoint($2, $3), 4326)`;
  const params = [v, lng, lat];

  const [areaRes, ctRes, schoolRes, singles, flood, noise, internet, devApps, privateRes] = await Promise.all([
    db.query<{ id: string; name: string; unit: string; city: string }>(
      `SELECT id, name, unit, city FROM areas WHERE version = $1 AND unit IN ('tor_nbhd','mis_area','ct_area') AND ST_Contains(geom, ${pt}) ORDER BY id LIMIT 1`, params),
    db.query<{ id: string; name: string }>(
      `SELECT id, name FROM areas WHERE version = $1 AND unit IN ('ct','ct_area') AND ST_Contains(geom, ${pt}) ORDER BY unit = 'ct' DESC, id LIMIT 1`, params),
    db.query<School & { level: string }>(
      `SELECT * FROM (
         SELECT id, name, coalesce(attrs->>'board', '') AS board, coalesce(attrs->>'board_type', '') AS board_type, attrs->>'level' AS level,
                attrs->'eqao' AS eqao, ST_Y(geom) AS lat, ST_X(geom) AS lng,
                round(ST_Distance(geom::geography, ${pt}::geography))::int AS distance_m,
                row_number() OVER (PARTITION BY (attrs->>'level' LIKE 'sec%') ORDER BY geom <-> ${pt}, id) AS rn
           FROM (SELECT * FROM pois WHERE version = $1 AND type = 'school' AND (attrs->>'level' LIKE 'elem%' OR attrs->>'level' LIKE 'sec%')
                 ORDER BY geom <-> ${pt} LIMIT 60) s) x
        WHERE (level LIKE 'elem%' AND rn <= 3) OR (level LIKE 'sec%' AND rn <= 2)
        ORDER BY distance_m, id`, params),
    db.query<Place & { kind: string }>(
      `SELECT k.kind, x.id, x.name, x.distance_m, x.lat, x.lng FROM unnest($4::text[], $5::text[]) AS k(kind, types)
       CROSS JOIN LATERAL (
         SELECT p.id, p.name, round(ST_Distance(p.geom::geography, ${pt}::geography))::int AS distance_m, ST_Y(p.geom) AS lat, ST_X(p.geom) AS lng
           FROM pois p WHERE p.version = $1 AND p.type = ANY(string_to_array(k.types, ','))
            AND (k.kind <> 'rapid_transit' OR ${SINGLE.rapid_transit!.filter})
          ORDER BY p.geom <-> ${pt}, p.id LIMIT 1) x`,
      [...params, Object.keys(SINGLE), Object.values(SINGLE).map((s) => s.types.join(','))]),
    db.query<{ inside: boolean; near: boolean; unavailable: boolean }>(
      `SELECT EXISTS (SELECT 1 FROM overlays WHERE version = $1 AND type = 'flood' AND ST_Contains(geom, ${pt})) AS inside,
              EXISTS (SELECT 1 FROM overlays WHERE version = $1 AND type = 'flood' AND ST_DWithin(geom::geography, ${pt}::geography, 30)) AS near,
              EXISTS (SELECT 1 FROM overlays WHERE version = $1 AND type = 'flood_unavailable' AND ST_Contains(geom, ${pt})) AS unavailable`, params),
    db.query<{ airport: string | null; highway_m: number | null; rail_m: number | null }>(
      `SELECT (SELECT label FROM overlays WHERE version = $1 AND type = 'airport_noise' AND ST_Contains(geom, ${pt}) ORDER BY id LIMIT 1) AS airport,
              (SELECT round(min(ST_Distance(geom::geography, ${pt}::geography)))::int FROM overlays WHERE version = $1 AND type = 'highway' AND ST_DWithin(geom::geography, ${pt}::geography, 5000)) AS highway_m,
              (SELECT round(min(ST_Distance(geom::geography, ${pt}::geography)))::int FROM overlays WHERE version = $1 AND type = 'rail' AND ST_DWithin(geom::geography, ${pt}::geography, 5000)) AS rail_m`, params),
    db.query<{ technology: string; max_down: string | null; meets: string | null; year: string | null }>(
      `SELECT name AS technology, attrs->>'max_down' AS max_down, attrs->>'meets' AS meets, attrs->>'year' AS year
         FROM pois WHERE version = $1 AND type = 'broadband' AND ST_DWithin(geom::geography, ${pt}::geography, 500)
        ORDER BY geom <-> ${pt}, id LIMIT 1`, params),
    // Phase 2 P2-5: active City of Toronto development applications within 1 km.
    db.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM pois WHERE version = $1 AND type = 'dev_app' AND ST_DWithin(geom::geography, ${pt}::geography, 1000)`, params),
    // D-180: the three closest private schools within 3 km (Ontario's private school list; no EQAO, no fees published).
    db.query<PrivateSchool>(
      `SELECT id, name, coalesce(attrs->>'level', '') AS level, coalesce(attrs->>'program', '') AS program,
              nullif(attrs->>'ossd', '') AS ossd, nullif(attrs->>'website', '') AS website,
              round(ST_Distance(geom::geography, ${pt}::geography))::int AS distance_m, ST_Y(geom) AS lat, ST_X(geom) AS lng
         FROM pois WHERE version = $1 AND type = 'private_school' AND ST_DWithin(geom::geography, ${pt}::geography, $4)
        ORDER BY geom <-> ${pt}, id LIMIT 3`, [...params, PRIVATE_SCHOOL_RADIUS_M]),
  ]);

  const area = areaRes.rows[0] ?? null;
  let nearBorder: { id: string; name: string; distance_m: number } | null = null;
  if (area) {
    const nb = await db.query<{ id: string; name: string; distance_m: number }>(
      `SELECT id, name, round(ST_Distance(geom::geography, ${pt}::geography))::int AS distance_m FROM areas
        WHERE version = $1 AND unit = $4 AND id <> $5 AND ST_DWithin(geom::geography, ${pt}::geography, 100)
        ORDER BY distance_m, id LIMIT 1`, [...params, area.unit, area.id]);
    nearBorder = nb.rows[0] ?? null;
  }

  const toSchool = (s: School & { level: string; eqao: unknown }) => {
    const e = (s.eqao ?? {}) as { value?: number | null; year?: string; status?: string };
    return { id: s.id, name: s.name, board: s.board, board_type: s.board_type.replace(/\s*board$/i, '').toLowerCase(), distance_m: s.distance_m,
      lat: round5(s.lat), lng: round5(s.lng), eqao: { value: e.value ?? null, year: e.year ?? '', status: e.status ?? 'not_available' }, board_lookup_url: boardLookupUrl(s.board) };
  };
  const single = Object.fromEntries(Object.keys(SINGLE).map((k) => {
    const r = singles.rows.find((x) => x.kind === k);
    return [k, r ? { id: r.id, name: r.name, distance_m: r.distance_m, lat: round5(r.lat), lng: round5(r.lng) } : null];
  }));
  const f = flood.rows[0]!;
  const floodStatus = f.inside ? 'inside' : f.near ? 'near_edge' : f.unavailable || !area ? 'not_available' : 'outside';
  const FLOOD_LABEL = {
    inside: 'This address is inside the regulatory flood plain.',
    near_edge: 'This address is within 30 m of the regulatory flood plain edge.',
    outside: 'This address is outside the regulatory flood plain.',
    not_available: 'No flood map is available for this location.',
  } as const;
  // The area's dev_apps_1km metric is "not available" when no file covers its city (pipeline D-160).
  const devAppsCovered = area
    ? ((await db.query<{ ok: boolean }>(
        `SELECT EXISTS (SELECT 1 FROM area_metrics WHERE version = $1 AND area_id = $2 AND metric_id = 'dev_apps_1km' AND status <> 'not_available') AS ok`,
        [live.version, area.id],
      )).rows[0]?.ok ?? false)
    : false;
  const n = noise.rows[0]!;
  const i = internet.rows[0];
  return {
    point: { lat: round5(lat), lng: round5(lng) },
    covered: area !== null,
    city: area?.city ?? null,
    area,
    ct: ctRes.rows[0] ?? null,
    near_border: nearBorder,
    schools: {
      elementary: schoolRes.rows.filter((s) => s.level.startsWith('elem')).map(toSchool),
      secondary: schoolRes.rows.filter((s) => s.level.startsWith('sec')).map(toSchool),
    },
    // Sorted by distance; website is the school's own site, where fees are posted (Ontario publishes none).
    private_schools: privateRes.rows
      .map((p) => ({ id: p.id, name: p.name, level: p.level, program: p.program, offers_ossd: p.ossd === null ? null : p.ossd === 'yes',
        website: p.website, distance_m: p.distance_m, lat: round5(p.lat), lng: round5(p.lng) }))
      .sort((a, b) => a.distance_m - b.distance_m || a.id.localeCompare(b.id)),
    ...single,
    flood: { status: floodStatus, label: FLOOD_LABEL[floodStatus] },
    noise: { airport_zone: n.airport, highway_m: n.highway_m, rail_m: n.rail_m,
      label: n.airport ? `Inside an airport noise zone (${n.airport})` : null },
    internet: i ? { technology: i.technology, max_down_mbps: i.max_down === null ? null : Number(i.max_down),
      meets_50_10: i.meets === '1' || i.meets === 'true', year: i.year } : null,
    // Only where the area's city has a development applications file loaded (D-160); null elsewhere.
    dev_apps_1km: devAppsCovered ? (devApps.rows[0]?.n ?? 0) : null,
    board_lookup_note: 'Confirm your designated school with the board',
  };
}

function round5(v: number): number {
  return Math.round(v * 1e5) / 1e5;
}
