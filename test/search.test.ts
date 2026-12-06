import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { testApp, ip } from './helpers/app.js';
import { stripUnit } from '../src/modules/search/service.js';
import { GeocoderUnavailable, type Geocoder } from '../src/modules/search/geocoder.js';
import { pool } from '../src/db/pool.js';

let app: FastifyInstance;
beforeAll(async () => {
  app = await testApp();
});
afterAll(async () => {
  await app.close();
});

const search = (q: string, a = app) => a.inject({ method: 'GET', url: `/search?q=${encodeURIComponent(q)}`, remoteAddress: ip() });

describe('GET /search', () => {
  it('returns area-name matches first with the documented shape', async () => {
    const res = await search('riverdale');
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.geocoder).toBe('ok');
    expect(body.results[0]).toEqual({ type: 'area', label: 'South Riverdale', sublabel: 'Toronto neighbourhood · Old Toronto', area_id: 'tor_nbhd_070', city: 'toronto', lat: expect.any(Number), lng: expect.any(Number), approximate: false });
  });

  it('matches Mississauga areas', async () => {
    const body = (await search('meadow')).json();
    expect(body.results.some((r: { area_id: string }) => r.area_id === 'mis_area_meadowvale')).toBe(true);
  });

  it('finds neighbourhoods by their former municipality, e.g. Etobicoke (D-158)', async () => {
    const body = (await search('etobicoke')).json();
    expect(body.results.length).toBeGreaterThan(0);
    for (const r of body.results.filter((x: { type: string }) => x.type === 'area')) expect(r.sublabel).toBe('Toronto neighbourhood · Etobicoke');
  });

  it('geocodes an address and attaches the containing area', async () => {
    const body = (await search('100 Queen St E')).json();
    expect(body.results).toEqual([{ type: 'address', label: '100 Queen St E', sublabel: 'Toronto', area_id: 'tor_nbhd_073', city: 'toronto', lat: 43.7, lng: -79.37, approximate: false }]);
  });

  it('strips unit numbers before geocoding (E-22)', async () => {
    expect(stripUnit('Unit 5, 10 Main St')).toBe('10 Main St');
    expect(stripUnit('5-10 Main St')).toBe('10 Main St');
    expect(stripUnit('10 Main St Apt 4')).toBe('10 Main St');
    const body = (await search('Unit 5, 10 Main St')).json();
    expect(body.results[0]).toMatchObject({ label: '10 Main St', area_id: 'tor_nbhd_070' });
  });

  it('marks postal-code results as approximate', async () => {
    const body = (await search('m4m1a1')).json();
    expect(body.results[0]).toMatchObject({ type: 'postal_code', approximate: true, area_id: 'tor_nbhd_070' });
  });

  it('drops results outside Toronto and Mississauga (E-02)', async () => {
    const body = (await search('50 Brampton Rd')).json();
    expect(body.results).toEqual([]);
  });

  it('answers a PO box with a notice and no address results (E-21)', async () => {
    const body = (await search('PO Box 123')).json();
    expect(body).toEqual({ results: [], geocoder: 'skipped', notice: 'Not a physical address' });
  });

  it('still returns area matches when the geocoder is down (E-20)', async () => {
    const down: Geocoder = { name: 'photon', search: async () => { throw new GeocoderUnavailable('down'); } };
    const a2 = await testApp({ geocoder: down });
    const body = (await search('Riverdale', a2)).json();
    expect(body.results[0].area_id).toBe('tor_nbhd_070');
    expect(body.geocoder).toBe('unavailable');
    await a2.close();
  });

  it('caches geocoder answers by a hash of the query, without storing the query or IP', async () => {
    let calls = 0;
    const counting: Geocoder = { name: 'photon', search: async () => { calls += 1; return [{ type: 'address', label: '9 Cache Ln', sublabel: 'Toronto', lat: 43.70, lng: -79.33 }]; } };
    const a2 = await testApp({ geocoder: counting });
    await search('9 Cache Lane', a2);
    await search('9 cache lane', a2);
    expect(calls).toBe(1);
    const rows = await pool.query(`SELECT * FROM geocode_cache`);
    const text = JSON.stringify(rows.rows);
    expect(text).not.toContain('Cache Lane');
    expect(Object.keys(rows.rows[0]).sort()).toEqual(['fetched_at', 'query_hash', 'results']);
    await a2.close();
  });

  it('treats LIKE wildcards in the query as plain text', async () => {
    const body = (await search('%%%')).json();
    expect(body.results).toEqual([]);
  });

  it('returns at most 6 results', async () => {
    const body = (await search('park')).json();
    expect(body.results.length).toBeLessThanOrEqual(6);
  });

  it('rejects queries shorter than 3 or longer than 200 characters', async () => {
    for (const q of ['ab', '  a ', 'x'.repeat(201), '\u0000\u0000abc']) {
      const res = await search(q);
      expect(res.statusCode).toBe(400);
      expect(res.json().error.code).toBe('VALIDATION_ERROR');
    }
    const missing = await app.inject({ method: 'GET', url: '/search', remoteAddress: ip() });
    expect(missing.statusCode).toBe(400);
  });

  it('rate limits per IP with 429 RATE_LIMITED', async () => {
    const a2 = await testApp({ config: { SEARCH_RATE_LIMIT_MAX: 3 } });
    const addr = ip();
    const codes: number[] = [];
    for (let i = 0; i < 5; i++) codes.push((await a2.inject({ method: 'GET', url: '/search?q=riverdale', remoteAddress: addr })).statusCode);
    expect(codes).toEqual([200, 200, 200, 429, 429]);
    const res = await a2.inject({ method: 'GET', url: '/search?q=riverdale', remoteAddress: addr });
    expect(res.json().error.code).toBe('RATE_LIMITED');
    expect(res.headers['retry-after']).toBeDefined();
    await a2.close();
  });
});

describe('GET /search logging (SPEC.md §11 Privacy, §16 Security)', () => {
  it('never writes the query to the log, on success, validation errors, geocoder outages or crashes', async () => {
    const { Writable } = await import('node:stream');
    const lines: string[] = [];
    const stream = new Writable({ write(chunk, _enc, cb) { lines.push(String(chunk)); cb(); } });
    const boom: Geocoder = { name: 'fixture', search: async () => { throw Object.assign(new Error('driver failed'), { detail: 'Key (q)=(zqmarker42 crash)' }); } };
    const logged = await testApp({ config: { LOG_LEVEL: 'info' }, logStream: stream });
    const crashing = await testApp({ config: { LOG_LEVEL: 'info' }, logStream: stream, geocoder: boom });
    try {
      const ok = await search('100 Queen St E zqmarker42', logged);
      expect(ok.statusCode).toBe(200);
      const tooShort = await logged.inject({ method: 'GET', url: '/search?q=zq', remoteAddress: ip() });
      expect(tooShort.statusCode).toBe(400);
      const tooLong = await search(`zqmarker42 ${'x'.repeat(300)}`, logged);
      expect(tooLong.statusCode).toBe(400);
      const outage = await search('geocoder down', logged);
      expect(outage.json().geocoder).toBe('unavailable');
      const crash = await search('12 zqmarker42 crash', crashing);
      expect([200, 500]).toContain(crash.statusCode);
    } finally {
      await logged.close();
      await crashing.close();
    }
    const out = lines.join('');
    // The log still says what happened: method, path without the query, status, request id.
    expect(out).toMatch(/"url":"\/search"/);
    expect(out).toMatch(/"statusCode":200/);
    expect(out).toMatch(/"reqId":"[\w-]+"/);
    expect(out).not.toContain('zqmarker42');
    expect(out).not.toContain('Queen');
    expect(out).not.toMatch(/geocoder down|geocoder%20down/);
  });
});
