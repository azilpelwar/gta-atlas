import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { testApp } from './helpers/app.js';
import { pool } from '../src/db/pool.js';

let app: FastifyInstance;
beforeAll(async () => {
  app = await testApp();
});
afterAll(async () => {
  await app.close();
});

const get = (id: string) => app.inject({ method: 'GET', url: `/places/${encodeURIComponent(id)}` });
/** The first live place of a type (optionally matching a name pattern). */
async function idOf(type: string, name = '%', level = '%'): Promise<string> {
  const r = await pool.query<{ id: string }>(
    `SELECT p.id FROM pois p JOIN data_versions v ON v.version = p.version AND v.status = 'live'
      WHERE p.type = $1 AND p.name LIKE $2 AND coalesce(p.attrs->>'level', '') LIKE $3 ORDER BY p.id LIMIT 1`,
    [type, name, level],
  );
  expect(r.rows.length).toBe(1);
  return r.rows[0]!.id;
}

describe('GET /places/:id (D-183)', () => {
  it('returns a public school with its board, EQAO and grade results', async () => {
    const ok = await pool.query<{ id: string }>(`SELECT id FROM pois WHERE type = 'school' AND attrs->'eqao'->>'status' = 'ok' AND attrs->>'level' LIKE 'elem%' ORDER BY id LIMIT 1`);
    const res = await get(ok.rows[0]!.id);
    expect(res.statusCode).toBe(200);
    expect(res.headers['cache-control']).toContain('max-age');
    const p = res.json();
    expect(Object.keys(p).sort()).toEqual(['address', 'facts', 'id', 'lat', 'lng', 'name', 'opening_hours', 'source', 'type', 'website']);
    expect(p).toMatchObject({ type: 'school', source: 'ont_schools', website: null });
    expect(p.facts.board).toEqual(expect.any(String));
    expect(p.facts.level).toMatch(/^(elem|sec)/);
    for (const [k, v] of Object.entries(p.facts as Record<string, unknown>)) expect(v, k).not.toBeNull();
    const scores = ['g3_reading', 'g3_math', 'g6_reading', 'g6_math'].filter((k) => k in p.facts);
    expect(scores.length).toBeGreaterThan(0);
    for (const k of scores) expect(typeof p.facts[k]).toBe('number');
  });

  it('shows no EQAO or grade results for a school whose results are suppressed ("N/D" is never a number)', async () => {
    const r = await pool.query<{ id: string }>(`SELECT id FROM pois WHERE type = 'school' AND attrs->'eqao'->>'status' = 'suppressed' ORDER BY id LIMIT 1`);
    const p = (await get(r.rows[0]!.id)).json();
    expect(Object.keys(p.facts).filter((k) => /^(eqao|g\d|osslt)/.test(k))).toEqual(p.facts.eqao_year ? ['eqao_year'] : []);
  });

  it('returns a private school with its website, address and OSSD flag, and no EQAO', async () => {
    const p = (await get(await idOf('private_school'))).json();
    expect(p.type).toBe('private_school');
    expect(p.website).toMatch(/^https?:\/\//);
    expect(p.address).toMatch(/,\s*[A-Z]\d[A-Z] ?\d[A-Z]\d$/);
    expect(typeof p.facts.offers_ossd).toBe('boolean');
    expect(p.facts).not.toHaveProperty('eqao');
  });

  it('returns licensed spaces for a Toronto child care centre and the address for an Ontario-file one', async () => {
    const tor = (await get(await idOf('child_care', 'Annex%'))).json();
    expect(Number.isInteger(tor.facts.spaces)).toBe(true);
    const r = await pool.query<{ id: string }>(`SELECT id FROM pois WHERE source_id = 'on_childcare' ORDER BY id LIMIT 1`);
    const ont = (await get(r.rows[0]!.id)).json();
    expect(ont.address).toEqual(expect.any(String));
  });

  it('returns OpenStreetMap details (address, hours, website) for groceries and libraries', async () => {
    const g = (await get(await idOf('grocery', '% Market 1'))).json();
    expect(g).toMatchObject({ type: 'grocery', source: 'osm', address: '100 Fixture Street', opening_hours: 'Mo-Su 08:00-22:00' });
    expect(g.facts.wheelchair).toBe('yes');
    const l = (await get(await idOf('library'))).json();
    expect(l.website).toBe('https://library.example.ca/');
    expect(l.facts.operator).toBe('Public Library (fixture)');
  });

  it('returns hospitals, stations, permits and development applications', async () => {
    const h = (await get(await idOf('hospital'))).json();
    expect(h.type).toBe('hospital');
    expect(h.facts).not.toHaveProperty('kind'); // the fixture file has no service type: left out, never ""

    const st = (await get(await idOf('station'))).json();
    expect(st.facts.mode).toEqual(expect.any(String));
    expect(typeof st.facts.frequent).toBe('boolean');
    const pm = (await get(await idOf('permit'))).json();
    expect(Number.isInteger(pm.facts.year)).toBe(true);
    const dev = await get(await idOf('dev_app'));
    expect(dev.statusCode).toBe(200);
    expect(dev.json().facts.application_type).toEqual(expect.any(String));
  });

  it('returns parks with their size, and pharmacies, cafés and clinics (D-184)', async () => {
    const park = (await get(await idOf('park'))).json();
    expect(park.type).toBe('park');
    expect(park.facts.area_ha).toBeGreaterThan(0);
    expect((await get(await idOf('pharmacy'))).json()).toMatchObject({ type: 'pharmacy', source: 'osm' });
    const cafe = (await get(await idOf('cafe'))).json();
    expect(['cafe', 'restaurant', 'fast_food']).toContain(cafe.facts.category);
    expect((await get(await idOf('clinic'))).statusCode).toBe(200);
  });

  it('never returns a website that is not a plain http(s) link', async () => {
    const id = await idOf('library');
    const before = await pool.query<{ attrs: unknown }>(`SELECT attrs FROM pois WHERE id = $1`, [id]);
    await pool.query(`UPDATE pois SET attrs = attrs || '{"website":"javascript:alert(1)"}'::jsonb WHERE id = $1`, [id]);
    try {
      expect((await get(id)).json().website).toBeNull();
    } finally {
      await pool.query(`UPDATE pois SET attrs = $2 WHERE id = $1`, [id, before.rows[0]!.attrs]);
    }
  });

  it('returns 404 for an unknown id and for a type the map does not draw', async () => {
    const res = await get('osm:n999999999');
    expect(res.statusCode).toBe(404);
    expect(res.json().error.code).toBe('NOT_FOUND');
    expect((await get(await idOf('onramp'))).statusCode).toBe(404);
    expect((await get(await idOf('broadband'))).statusCode).toBe(404);
  });

  it('returns 400 for a malformed id', async () => {
    for (const bad of ['no-colon', 'osm:', "osm:n1'; DROP TABLE pois;--", `osm:${'x'.repeat(200)}`]) {
      const res = await get(bad);
      expect(res.statusCode, bad).toBe(400);
      expect(res.json().error.code).toBe('VALIDATION_ERROR');
    }
  });
});
