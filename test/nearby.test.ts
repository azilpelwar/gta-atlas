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

const near = (q: string) => app.inject({ method: 'GET', url: `/nearby?${q}` });

describe('GET /nearby', () => {
  it('returns the area, tract, schools and nearest places for a point', async () => {
    const res = await near('lat=43.70&lng=-79.33');
    expect(res.statusCode).toBe(200);
    const b = res.json();
    expect(b.covered).toBe(true);
    expect(b.city).toBe('toronto');
    expect(b.area).toEqual({ id: 'tor_nbhd_070', name: 'South Riverdale', unit: 'tor_nbhd', city: 'toronto' });
    expect(b.ct.id).toMatch(/^ct_/);
    expect(b.schools.elementary.length).toBe(3);
    expect(b.schools.secondary.length).toBe(2);
    const d = b.schools.elementary.map((s: { distance_m: number }) => s.distance_m);
    expect([...d].sort((x, y) => x - y)).toEqual(d);
    expect(b.schools.elementary[0]).toEqual({
      id: expect.any(String), name: expect.any(String), board: expect.any(String), board_type: expect.any(String), distance_m: expect.any(Number),
      lat: expect.any(Number), lng: expect.any(Number), eqao: expect.objectContaining({ year: expect.any(String), status: expect.any(String) }), board_lookup_url: expect.any(String),
    });
    expect(b.board_lookup_note).toBe('Confirm your designated school with the board');
    for (const k of ['hospital', 'grocery', 'park', 'library', 'community_centre', 'child_care', 'rapid_transit', 'highway_onramp']) {
      expect(b, k).toHaveProperty(k);
    }
    expect(b.rapid_transit).toMatchObject({ id: expect.any(String), distance_m: expect.any(Number) });
    expect(['inside', 'near_edge', 'outside', 'not_available']).toContain(b.flood.status);
    expect(b.noise).toHaveProperty('airport_zone');
  });

  it('lists up to 3 private schools within 3 km, closest first, with no EQAO and an https website or null (D-180)', async () => {
    const b = (await near('lat=43.70&lng=-79.33')).json();
    expect(b.private_schools.length).toBeGreaterThan(0);
    expect(b.private_schools.length).toBeLessThanOrEqual(3);
    const d = b.private_schools.map((s: { distance_m: number }) => s.distance_m);
    expect([...d].sort((x, y) => x - y)).toEqual(d);
    for (const s of b.private_schools) {
      expect(s).toEqual({
        id: expect.stringMatching(/^on_private_schools:/), name: expect.any(String), level: expect.stringMatching(/^(elementary|secondary|elementary and secondary)$/),
        program: expect.any(String), offers_ossd: expect.any(Boolean), website: s.website === null ? null : expect.stringMatching(/^https:\/\//),
        distance_m: expect.any(Number), lat: expect.any(Number), lng: expect.any(Number),
      });
      expect(s.distance_m).toBeLessThanOrEqual(3000);
      expect(s).not.toHaveProperty('eqao');
    }
    // Private schools never enter the public school lists.
    const publicIds = [...b.schools.elementary, ...b.schools.secondary].map((s: { id: string }) => s.id);
    expect(publicIds.some((id: string) => id.startsWith('on_private_schools:'))).toBe(false);
  });

  it('returns an empty private school list where none is within 3 km', async () => {
    const b = (await near('lat=44.4&lng=-78.7')).json();
    expect(b.private_schools).toEqual([]);
  });

  it('shows a suppressed school result as null, never 0 (E-07)', async () => {
    const b = (await near('lat=43.70&lng=-79.33')).json();
    const all = [...b.schools.elementary, ...b.schools.secondary];
    for (const s of all) if (s.eqao.status !== 'ok') expect(s.eqao.value).toBeNull();
  });

  it('reports flood status not_available where no flood map covers the point (AC-17)', async () => {
    // The fixture marks part of Mississauga (Credit Valley) as having no flood map.
    const b = (await near('lat=43.61&lng=-79.74')).json();
    expect(b.flood.status).toBe('not_available');
  });

  it('returns covered:false inside the box but outside both cities, with schools still filled (E-02)', async () => {
    const b = (await near('lat=43.70&lng=-79.70')).json();
    expect(b.covered).toBe(false);
    expect(b.city).toBeNull();
    expect(b.area).toBeNull();
    expect(b.schools.elementary.length + b.schools.secondary.length).toBeGreaterThan(0);
    expect(b.flood.status).toBe('not_available');
  });

  it('names the neighbouring area when the point is near a border (E-03)', async () => {
    const b = (await near('lat=43.70&lng=-79.3502')).json();
    expect(b.area.id).toBe('tor_nbhd_073');
    expect(b.near_border).toMatchObject({ id: 'tor_nbhd_070', distance_m: expect.any(Number) });
  });

  it('counts active Toronto development applications within 1 km, and gives null outside Toronto (P2-5)', async () => {
    const tor = (await near('lat=43.70&lng=-79.33')).json();
    expect(typeof tor.dev_apps_1km).toBe('number');
    expect(tor.dev_apps_1km).toBeGreaterThanOrEqual(0);
    const mis = (await near('lat=43.61&lng=-79.74')).json(); // Meadowvale in the fixture data
    expect(mis.city).toBe('mississauga');
    expect(mis.dev_apps_1km).toBeNull();
  });

  it('accepts points in Durham Region now that it is covered (Phase 2 coverage box)', async () => {
    const res = await near('lat=43.90&lng=-78.85');
    expect(res.statusCode).toBe(200);
  });

  it('returns 400 OUT_OF_COVERAGE outside the GTA box', async () => {
    for (const q of ['lat=45&lng=-79.3', 'lat=43.7&lng=-81', 'lat=0&lng=0']) {
      const res = await near(q);
      expect(res.statusCode).toBe(400);
      expect(res.json().error.code).toBe('OUT_OF_COVERAGE');
    }
  });

  it('returns 400 VALIDATION_ERROR for missing or non-numeric coordinates', async () => {
    for (const q of ['lat=43.7', 'lng=-79.3', 'lat=abc&lng=-79.3', 'lat=43.7&lng=1e5', 'lat=NaN&lng=-79.3', 'lat=&lng=']) {
      const res = await near(q);
      expect(res.statusCode, q).toBe(400);
      expect(res.json().error.code).toBe('VALIDATION_ERROR');
    }
  });
});
