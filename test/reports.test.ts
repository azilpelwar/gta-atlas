import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { testApp, ip } from './helpers/app.js';
import { pool } from '../src/db/pool.js';
import { sendDigest } from '../src/modules/reports/service.js';
import { createMailer } from '../src/lib/mailer.js';

let app: FastifyInstance;
beforeAll(async () => {
  app = await testApp();
  await pool.query('TRUNCATE reports');
});
afterAll(async () => {
  await app.close();
});

const post = (body: unknown, addr = ip(), a = app) =>
  a.inject({ method: 'POST', url: '/reports', payload: body as object, remoteAddress: addr });

describe('POST /reports', () => {
  it('stores a report and returns 201 without echoing the email', async () => {
    const res = await post({ area_id: 'tor_nbhd_070', metric: 'crime_rate', comment: '  Crime number looks too high  ', email: 'person@example.com' });
    expect(res.statusCode).toBe(201);
    const body = res.json();
    expect(Object.keys(body).sort()).toEqual(['created_at', 'id', 'status']);
    expect(body.status).toBe('received');
    expect(body.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(res.body).not.toContain('person@example.com');
    const row = (await pool.query('SELECT comment, metric, email, status FROM reports WHERE id = $1', [body.id])).rows[0];
    expect(row).toEqual({ comment: 'Crime number looks too high', metric: 'crime_rate', email: 'person@example.com', status: 'new' });
  });

  it('accepts a report without metric or email, and an empty email', async () => {
    expect((await post({ area_id: 'mis_area_meadowvale', comment: 'Park missing' })).statusCode).toBe(201);
    expect((await post({ area_id: 'mis_area_meadowvale', comment: 'Park missing', email: '' })).statusCode).toBe(201);
  });

  it('strips unknown fields (mass assignment)', async () => {
    const res = await post({ area_id: 'tor_nbhd_070', comment: 'x', status: 'closed', id: '00000000-0000-0000-0000-000000000000' });
    expect(res.statusCode).toBe(201);
    const row = (await pool.query('SELECT id, status FROM reports WHERE id = $1', [res.json().id])).rows[0];
    expect(row.status).toBe('new');
    expect(row.id).not.toBe('00000000-0000-0000-0000-000000000000');
  });

  it('rejects a filled honeypot with 400 REJECTED and stores nothing (E-23)', async () => {
    const before = Number((await pool.query('SELECT count(*) FROM reports')).rows[0].count);
    const res = await post({ area_id: 'tor_nbhd_070', comment: 'buy now', website: 'http://spam.example' });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.code).toBe('REJECTED');
    expect(Number((await pool.query('SELECT count(*) FROM reports')).rows[0].count)).toBe(before);
  });

  it('validates fields', async () => {
    const cases: unknown[] = [
      {},
      { area_id: 'tor_nbhd_070' },
      { area_id: 'tor_nbhd_070', comment: '   ' },
      { area_id: 'tor_nbhd_070', comment: 'x'.repeat(1001) },
      { area_id: 'bad id', comment: 'x' },
      { area_id: 'tor_nbhd_070', comment: 'x', email: 'not-an-email' },
      { area_id: 'tor_nbhd_070', comment: 'x', metric: 'DROP TABLE' },
      { area_id: 'tor_nbhd_070', comment: 123 },
    ];
    for (const c of cases) {
      const res = await post(c);
      expect(res.statusCode, JSON.stringify(c)).toBe(400);
      expect(res.json().error.code).toBe('VALIDATION_ERROR');
    }
  });

  it('accepts exactly 1,000 characters', async () => {
    expect((await post({ area_id: 'tor_nbhd_070', comment: 'y'.repeat(1000) })).statusCode).toBe(201);
  });

  it('cannot dodge the limit with a forged X-Forwarded-For from an untrusted peer (D-131)', async () => {
    const a = await testApp({ config: { TRUST_PROXY: ['loopback', 'uniquelocal'] } });
    try {
      const codes: number[] = [];
      for (let i = 0; i < 7; i++) {
        const res = await a.inject({ method: 'POST', url: '/reports', payload: { area_id: 'tor_nbhd_070', comment: `xff ${i}` },
          remoteAddress: '203.0.113.7', headers: { 'x-forwarded-for': `198.51.100.${i}` } });
        codes.push(res.statusCode);
      }
      expect(codes).toEqual([201, 201, 201, 201, 201, 429, 429]);
    } finally {
      await a.close();
    }
  });

  it('returns 400, not 500, for a comment containing NUL', async () => {
    const res = await post({ area_id: 'tor_nbhd_070', comment: 'bad\u0000byte' });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.code).toBe('VALIDATION_ERROR');
  });

  it('returns 400 for malformed JSON', async () => {
    const res = await app.inject({ method: 'POST', url: '/reports', headers: { 'content-type': 'application/json' }, payload: '{"area_id":', remoteAddress: ip() });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.code).toBe('VALIDATION_ERROR');
  });

  it('returns 404 for an area that does not exist', async () => {
    const res = await post({ area_id: 'tor_nbhd_999', comment: 'x' });
    expect(res.statusCode).toBe(404);
    expect(res.json().error.code).toBe('NOT_FOUND');
  });

  it('allows 5 reports per IP per window, then 429', async () => {
    const addr = ip();
    const codes: number[] = [];
    for (let i = 0; i < 7; i++) codes.push((await post({ area_id: 'tor_nbhd_070', comment: `r${i}` }, addr)).statusCode);
    expect(codes).toEqual([201, 201, 201, 201, 201, 429, 429]);
  });
});

describe('report digest job', () => {
  it('emails new reports once, marks them digested, and deletes reports past retention', async () => {
    await pool.query(`INSERT INTO reports (area_id, comment, created_at) VALUES ('tor_nbhd_070', 'ancient', now() - interval '400 days')`);
    const mailer = createMailer({ MAILER: 'memory', SMTP_URL: '', ALERT_EMAIL_TO: '', ALERT_EMAIL_FROM: '' });
    const first = await sendDigest(pool, mailer, 365, false);
    expect(first.deleted).toBe(1);
    expect(first.sent).toBeGreaterThan(0);
    expect(mailer.sent).toHaveLength(1);
    expect(mailer.sent[0]!.text).toContain('Crime number looks too high');
    expect(mailer.sent[0]!.text).not.toContain('person@example.com');
    const second = await sendDigest(pool, mailer, 365, false);
    expect(second.sent).toBe(0);
    expect(mailer.sent).toHaveLength(1);
  });
});
