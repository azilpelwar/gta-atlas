import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { testApp } from './helpers/app.js';

let app: FastifyInstance;
beforeAll(async () => {
  app = await testApp();
});
afterAll(async () => {
  await app.close();
});

const get = (url: string) => app.inject({ method: 'GET', url });

describe('GET /areas/:id', () => {
  it('returns the full area record with the documented shape', async () => {
    const res = await get('/areas/tor_nbhd_070');
    expect(res.statusCode).toBe(200);
    const a = res.json();
    expect(Object.keys(a).sort()).toEqual(
      ['bbox', 'breakdowns', 'centroid', 'children', 'city', 'district', 'id', 'low_confidence_reason', 'metrics', 'name', 'nearby_child_care', 'nearby_permits', 'nearby_schools', 'parent', 'population', 'slug', 'tract', 'unit', 'updated', 'version'].sort(),
    );
    expect(a).toMatchObject({ id: 'tor_nbhd_070', unit: 'tor_nbhd', name: 'South Riverdale', slug: 'south-riverdale', city: 'toronto', parent: null, version: 'v20261206', updated: '2026-12-06' });
    expect(a.children).toEqual(['ct_5350015.00', 'ct_5350016.00']);
    expect(a.tract).toBeNull();
    expect(typeof a.district).toBe('string');
    expect(a.bbox).toHaveLength(4);
    const m = a.metrics.eqao_avg;
    expect(Object.keys(m).sort()).toEqual(['city_median', 'class', 'label', 'pct_city', 'source', 'status', 'unit', 'value', 'year'].sort());
    expect(m.source).toBe('ont_schools');
  });

  it('orients pct_city so 100 is best for lower-is-better layers', async () => {
    const a = (await get('/areas/tor_nbhd_070')).json();
    const all = await Promise.all(['tor_nbhd_088', 'tor_nbhd_095', 'tor_nbhd_098', 'tor_nbhd_066', 'tor_nbhd_085', 'tor_nbhd_078', 'tor_nbhd_073', 'tor_nbhd_070', 'tor_nbhd_160', 'tor_nbhd_165', 'tor_nbhd_069'].map((id) => get(`/areas/${id}`).then((r) => r.json())));
    const ok = all.filter((x) => x.metrics.transit_dist_m?.status === 'ok');
    const nearest = ok.reduce((b, x) => (x.metrics.transit_dist_m.value < b.metrics.transit_dist_m.value ? x : b));
    const farthest = ok.reduce((b, x) => (x.metrics.transit_dist_m.value > b.metrics.transit_dist_m.value ? x : b));
    expect(nearest.metrics.transit_dist_m.pct_city).toBeGreaterThan(farthest.metrics.transit_dist_m.pct_city);
    expect(a.metrics.transit_dist_m.pct_city).toBeGreaterThanOrEqual(0);
  });

  it('never returns 0 in place of a suppressed value (E-07)', async () => {
    const ct = (await get('/areas/ct_5350004.00')).json();
    const hidden = Object.values(ct.metrics as Record<string, { status: string; value: number | null }>).filter((m) => m.status === 'suppressed' || m.status === 'not_available');
    expect(hidden.length).toBeGreaterThan(0);
    for (const m of hidden) expect(m.value).toBeNull();
  });

  it('flags a tiny-population area as low confidence (E-06)', async () => {
    const a = (await get('/areas/tor_nbhd_168')).json();
    expect(a.low_confidence_reason).not.toBeNull();
    expect(Object.values(a.metrics as Record<string, { status: string }>).some((m) => m.status === 'low_confidence')).toBe(true);
  });

  it('returns Mississauga areas by slug id', async () => {
    const res = await get('/areas/mis_area_meadowvale');
    expect(res.statusCode).toBe(200);
    expect(res.json().city).toBe('mississauga');
  });

  it('returns 400 for a malformed id', async () => {
    for (const id of ['bad', 'tor_nbhd_7', "tor_nbhd_070'--", 'ct_123', '%00', 'a'.repeat(300)]) {
      const res = await get(`/areas/${encodeURIComponent(id)}`);
      expect(res.statusCode).toBe(400);
      expect(res.json().error.code).toBe('VALIDATION_ERROR');
    }
  });

  it('accepts Brampton and Durham tract-area ids (Phase 2) and rejects malformed ones', async () => {
    expect((await get('/areas/ct_area_5350576.93')).statusCode).toBe(404); // valid shape, not in the fixture data
    for (const id of ['ct_area_535', 'ct_area_5350576.9', 'ct_area_x350576.93']) expect((await get(`/areas/${id}`)).statusCode).toBe(400);
  });

  it('returns 404 for an unknown id', async () => {
    const res = await get('/areas/tor_nbhd_999');
    expect(res.statusCode).toBe(404);
    expect(res.json()).toEqual({ error: { code: 'NOT_FOUND', message: 'Area not found', details: [] } });
  });
});

describe('GET /areas?ids=', () => {
  it('returns records in the order requested', async () => {
    const res = await get('/areas?ids=tor_nbhd_069,tor_nbhd_070');
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.areas.map((a: { id: string }) => a.id)).toEqual(['tor_nbhd_069', 'tor_nbhd_070']);
    expect(body.mixed_cities).toBe(false);
  });

  it('allows census tracts from both cities and flags mixed_cities (E-17)', async () => {
    const body = (await get('/areas?ids=ct_5350001.00,ct_5350801.01')).json();
    expect(body.areas).toHaveLength(2);
    expect(body.mixed_cities).toBe(true);
  });

  it('allows a Toronto neighbourhood with a Mississauga character area and flags mixed_cities (E-17)', async () => {
    const mis = (await get('/meta')).json().areas_index.find((a: { unit: string }) => a.unit === 'mis_area').id as string;
    const res = await get(`/areas?ids=tor_nbhd_070,${mis}`);
    expect(res.statusCode).toBe(200);
    expect(res.json().areas.map((a: { id: string }) => a.id)).toEqual(['tor_nbhd_070', mis]);
    expect(res.json().mixed_cities).toBe(true);
  });

  it('rejects more than 3 ids', async () => {
    const res = await get('/areas?ids=tor_nbhd_069,tor_nbhd_070,tor_nbhd_073,tor_nbhd_078');
    expect(res.statusCode).toBe(400);
    expect(res.json().error.code).toBe('VALIDATION_ERROR');
  });

  it('rejects mixed units, duplicates, a missing ids param and malformed ids', async () => {
    for (const q of ['ids=tor_nbhd_070,ct_5350001.00', 'ids=tor_nbhd_070,tor_nbhd_070', '', 'ids=', 'ids=nope']) {
      const res = await get(`/areas?${q}`);
      expect(res.statusCode, q).toBe(400);
      expect(res.json().error.code).toBe('VALIDATION_ERROR');
    }
  });

  it('returns 404 when any id is unknown', async () => {
    const res = await get('/areas?ids=tor_nbhd_070,tor_nbhd_999');
    expect(res.statusCode).toBe(404);
  });
});

describe('GET /areas/:id nearby permits (SPEC.md §5 L24, D-174)', () => {
  it('lists only permits from the recent-construction period and the area\'s own city, largest first', async () => {
    const res = await app.inject({ method: 'GET', url: '/areas/tor_nbhd_085' });
    expect(res.statusCode).toBe(200);
    const rec = res.json();
    const period = rec.metrics.major_permits_1km.year as string;
    const [from, to] = period.split('-').map(Number);
    const addresses = rec.nearby_permits.map((p: { address: string }) => p.address);
    // Regression fixture: an old 900-home permit (2015) and an in-period 2-home permit (2025) beside the centre.
    expect(addresses).not.toContain('1 Old Tower Rd');
    expect(addresses).toContain('2 Small Infill Rd');
    for (const p of rec.nearby_permits) {
      expect(p.year).toBeGreaterThanOrEqual(from!);
      expect(p.year).toBeLessThanOrEqual(to!);
    }
    const units = rec.nearby_permits.map((p: { units: number | null }) => p.units ?? 0);
    expect(units).toEqual([...units].sort((a, b) => b - a));
    // The major-permit count uses the same rules: every listed permit with 10+ homes is one of the counted ones.
    expect(rec.nearby_permits.filter((p: { units: number | null }) => (p.units ?? 0) >= 10).length).toBeLessThanOrEqual(rec.metrics.major_permits_1km.value);
  });
});

describe('GET /areas/:id nearby permits across a city line', () => {
  it('never lists another city\'s permit, even within 1 km', async () => {
    const { pool } = await import('../src/db/pool.js');
    const a = (await app.inject({ method: 'GET', url: '/areas/tor_nbhd_085' })).json();
    const year = Number(String(a.metrics.major_permits_1km.year).slice(-4));
    await pool.query(
      `INSERT INTO pois (version, id, type, name, source_id, attrs, geom)
       VALUES ($1, 'mis_permits:XCITY1', 'permit', 'x', 'mis_permits', $2, ST_SetSRID(ST_MakePoint($3, $4), 4326))`,
      [a.version, { address: '3 Other City Rd', units: '5000', year: String(year), city: 'mississauga' }, a.centroid.lng, a.centroid.lat],
    );
    try {
      const rec = (await app.inject({ method: 'GET', url: '/areas/tor_nbhd_085' })).json();
      expect(rec.nearby_permits.map((p: { address: string }) => p.address)).not.toContain('3 Other City Rd');
    } finally {
      await pool.query(`DELETE FROM pois WHERE version = $1 AND id = 'mis_permits:XCITY1'`, [a.version]);
    }
  });
});

describe('GET /areas/:id named schools and child care (D-182)', () => {
  const sorted = (xs: number[]) => [...xs].sort((a, b) => a - b);

  it('lists child care centres within 1 km of the centre, closest first, never more than the count', async () => {
    const res = await app.inject({ method: 'GET', url: '/areas/tor_nbhd_070' });
    expect(res.statusCode).toBe(200);
    const rec = res.json();
    expect(Array.isArray(rec.nearby_child_care)).toBe(true);
    for (const c of rec.nearby_child_care) {
      expect(Object.keys(c).sort()).toEqual(['address', 'distance_m', 'name', 'spaces']);
      expect(typeof c.name).toBe('string');
      expect(c.distance_m).toBeLessThanOrEqual(1000);
      expect(c.spaces === null || Number.isInteger(c.spaces)).toBe(true);
    }
    const d = rec.nearby_child_care.map((c: { distance_m: number }) => c.distance_m);
    expect(d).toEqual(sorted(d));
    expect(rec.nearby_child_care.length).toBeLessThanOrEqual(Math.min(10, rec.metrics.childcare_count_1km?.value ?? 10));
  });

  it('names an area\'s child care centres in every city that has a source', async () => {
    const { pool } = await import('../src/db/pool.js');
    const { rows } = await pool.query<{ id: string }>(
      `SELECT a.id FROM areas a JOIN data_versions v ON v.version = a.version AND v.status = 'live'
        WHERE a.unit <> 'peel_div' AND EXISTS (SELECT 1 FROM pois p WHERE p.version = a.version AND p.type = 'child_care'
          AND ST_DWithin(p.geom::geography, a.centroid::geography, 1000)) ORDER BY a.city <> 'toronto' DESC, a.id LIMIT 1`);
    expect(rows.length).toBe(1);
    const rec = (await app.inject({ method: 'GET', url: `/areas/${rows[0]!.id}` })).json();
    expect(rec.nearby_child_care.length).toBeGreaterThan(0);
  });

  it('lists public and private schools in or near the area, closest first, each with its own fields', async () => {
    const { pool } = await import('../src/db/pool.js');
    const { rows } = await pool.query<{ id: string }>(
      `SELECT a.id FROM areas a JOIN data_versions v ON v.version = a.version AND v.status = 'live'
        WHERE a.unit <> 'peel_div'
          AND EXISTS (SELECT 1 FROM pois p WHERE p.version = a.version AND p.type = 'private_school' AND ST_DWithin(p.geom::geography, a.centroid::geography, 1000))
          AND EXISTS (SELECT 1 FROM pois p WHERE p.version = a.version AND p.type = 'school' AND ST_DWithin(p.geom::geography, a.centroid::geography, 1000))
        ORDER BY a.id LIMIT 1`);
    expect(rows.length).toBe(1);
    const rec = (await app.inject({ method: 'GET', url: `/areas/${rows[0]!.id}` })).json();
    const list = rec.nearby_schools as { name: string; kind: string; level: string; board: string | null; eqao: number | null; website: string | null; distance_m: number }[];
    expect(list.length).toBeGreaterThan(0);
    expect(list.length).toBeLessThanOrEqual(12);
    expect(list.map((s) => s.distance_m)).toEqual(sorted(list.map((s) => s.distance_m)));
    const pub = list.find((s) => s.kind === 'public')!;
    const priv = list.find((s) => s.kind === 'private')!;
    expect(Object.keys(pub).sort()).toEqual(['board', 'distance_m', 'eqao', 'kind', 'level', 'name', 'website']);
    expect(pub.board).toEqual(expect.any(String));
    expect(pub.website).toBeNull();
    expect(pub.level).toMatch(/^(elem|sec)/);
    expect(priv.board).toBeNull();
    expect(priv.eqao).toBeNull();
  });

  it('gives Peel police divisions no named lists', async () => {
    const { pool } = await import('../src/db/pool.js');
    const { rows } = await pool.query<{ id: string }>(
      `SELECT a.id FROM areas a JOIN data_versions v ON v.version = a.version AND v.status = 'live' WHERE a.unit = 'peel_div' ORDER BY a.id LIMIT 1`);
    expect(rows.length).toBe(1);
    const rec = (await app.inject({ method: 'GET', url: `/areas/${rows[0]!.id}` })).json();
    expect(rec.nearby_child_care).toEqual([]);
    expect(rec.nearby_schools).toEqual([]);
  });
});

