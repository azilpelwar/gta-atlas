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

describe('GET /health', () => {
  it('returns the exact health body', async () => {
    const res = await app.inject({ method: 'GET', url: '/health' });
    expect(res.statusCode).toBe(200);
    expect(res.body).toBe('{"status":"ok"}');
  });
});

describe('GET /meta', () => {
  it('returns the live version, layers, chips, sources and an ETag', async () => {
    const res = await app.inject({ method: 'GET', url: '/meta' });
    expect(res.statusCode).toBe(200);
    expect(res.headers.etag).toMatch(/^"[0-9a-f]{32}"$/);
    const body = res.json();
    expect(body.version).toBe('v20261206');
    expect(body.built_at).toBe('2026-12-06T03:00:00.000Z');
    expect(body.tiles.areas).toBe('/tiles/v20261206/areas.pmtiles');
    expect(body.coverage_box).toEqual({ min_lat: 43.4, max_lat: 44.5, min_lng: -80.1, max_lng: -78.6 });
    expect(Array.isArray(body.layers)).toBe(true);
    expect(body.chips.length).toBe(6);
    expect(body.areas_index.some((a: { id: string }) => a.id === 'tor_nbhd_070')).toBe(true);
    expect(body).not.toHaveProperty('catalogue');
  });

  it('lists the development applications overlay and French labels for every layer (P2-5, P2-6)', async () => {
    const body = (await app.inject({ method: 'GET', url: '/meta' })).json();
    expect(body.overlays.map((o: { id: string }) => o.id)).toContain('dev_apps');
    for (const l of body.layers) expect(body.i18n.fr.layers[l.id]?.name, l.id).toEqual(expect.any(String));
    for (const c of body.chips) expect(body.i18n.fr.chips[c.id], c.id).toEqual(expect.any(String));
  });

  it('lists the cities that have areas in this version, with a bounding box (Phase 2 §5)', async () => {
    const body = (await app.inject({ method: 'GET', url: '/meta' })).json();
    expect(body.cities.map((c: { id: string }) => c.id)).toEqual(['toronto', 'mississauga']);
    const tor = body.cities[0];
    expect(tor.label).toBe('Toronto');
    expect(tor.bbox).toHaveLength(4);
    expect(tor.bbox[0]).toBeLessThan(tor.bbox[2]);
    expect(tor.bbox[1]).toBeLessThan(tor.bbox[3]);
  });

  it('never lists L13 (Languages and origins) as a map layer (AC-14)', async () => {
    const body = (await app.inject({ method: 'GET', url: '/meta' })).json();
    expect(body.layers.map((l: { id: string }) => l.id)).not.toContain('l13');
  });

  it('gives each scored layer 6 class breaks per city', async () => {
    const body = (await app.inject({ method: 'GET', url: '/meta' })).json();
    const l03 = body.layers.find((l: { id: string }) => l.id === 'l03');
    expect(l03.scored).toEqual({ toronto: true, mississauga: true, brampton: false, durham: false });
    for (const city of ['toronto', 'mississauga']) {
      const breaks = Object.values(l03.classes[city])[0] as number[];
      expect(breaks).toHaveLength(6);
      expect([...breaks].sort((a, b) => a - b)).toEqual(breaks);
    }
  });

  it('marks a layer with fewer than 10 units in a city as not scored there (E-12)', async () => {
    const body = (await app.inject({ method: 'GET', url: '/meta' })).json();
    const l01 = body.layers.find((l: { id: string }) => l.id === 'l01');
    expect(l01.scored.mississauga).toBe(false);
  });

  it('answers 304 when If-None-Match matches', async () => {
    const first = await app.inject({ method: 'GET', url: '/meta' });
    const res = await app.inject({ method: 'GET', url: '/meta', headers: { 'if-none-match': first.headers.etag as string } });
    expect(res.statusCode).toBe(304);
    expect(res.body).toBe('');
  });
});

describe('unknown routes', () => {
  it('returns 404 in the error shape', async () => {
    const res = await app.inject({ method: 'GET', url: '/nope' });
    expect(res.statusCode).toBe(404);
    expect(res.json()).toEqual({ error: { code: 'NOT_FOUND', message: 'Route not found', details: [] } });
  });
});
