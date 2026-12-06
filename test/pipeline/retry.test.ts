/**
 * Download retries and the fetch report: failure kinds from Node's real error shapes, backoff timing, no retry on a
 * 4xx, acquire() recording every try per source, and the report naming the failed source, its cause and the fix.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import path from 'node:path';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import { acquire, type FetchContext } from '../../pipeline/fetch.js';
import { backoffDelay, classify, describeError, HttpError, withRetry, type AttemptRecord } from '../../pipeline/retry.js';
import { renderFetchReport, writeFetchReport, type FetchReportEntry } from '../../pipeline/report.js';
import { silentLogger } from '../../pipeline/util.js';
import type { SourceConfig } from '../../pipeline/config.js';

// The shapes Node's fetch (undici) really throws.
const reset = () => new TypeError('fetch failed', { cause: Object.assign(new Error('read ECONNRESET'), { code: 'ECONNRESET' }) });
const cut = () => new TypeError('terminated', { cause: Object.assign(new Error('other side closed'), { code: 'UND_ERR_SOCKET' }) });
const timeout = () => new DOMException('The operation was aborted due to timeout', 'TimeoutError');

const noSleep = { sleep: async () => undefined };

describe('classify and describeError', () => {
  it('names the kind of each real failure shape', () => {
    expect(classify(reset())).toBe('network');
    expect(classify(cut())).toBe('connection_cut');
    expect(classify(timeout())).toBe('timeout');
    expect(classify(new HttpError(502, 'x: HTTP 502'))).toBe('http_server');
    expect(classify(new HttpError(429, 'x: HTTP 429'))).toBe('http_rate_limited');
    expect(classify(new HttpError(404, 'x: HTTP 404'))).toBe('http_client');
    expect(classify(new Error('bad zip'))).toBe('other');
  });

  it('shows the hidden cause behind "fetch failed" and "terminated"', () => {
    expect(describeError(reset())).toBe('fetch failed ← read ECONNRESET');
    expect(describeError(cut())).toBe('terminated ← UND_ERR_SOCKET: other side closed');
  });
});

describe('withRetry', () => {
  it('retries a transient failure with doubling waits, then succeeds', async () => {
    const waits: number[] = [];
    const log: AttemptRecord[] = [];
    let n = 0;
    const out = await withRetry('s', { attempts: 3, baseDelayMs: 2000 }, { attemptLog: log, sleep: async (ms) => void waits.push(ms) }, async () => {
      n++;
      if (n < 3) throw n === 1 ? reset() : cut();
      return 'done';
    });
    expect(out).toBe('done');
    expect(waits).toEqual([2000, 4000]);
    expect(log.map((a) => [a.attempt, a.ok, a.kind])).toEqual([[1, false, 'network'], [2, false, 'connection_cut'], [3, true, undefined]]);
  });

  it('does not retry a 4xx and reports it as http_client', async () => {
    let n = 0;
    const err = await withRetry('s', { attempts: 5, baseDelayMs: 1 }, noSleep, async () => {
      n++;
      throw new HttpError(404, 'host: HTTP 404');
    }).catch((e: unknown) => e as { kind: string; message: string });
    expect(n).toBe(1);
    expect(err.kind).toBe('http_client');
    expect(err.message).toBe('host: HTTP 404');
  });

  it('gives up after the last try and says how many were made', async () => {
    const err = await withRetry('s', { attempts: 3, baseDelayMs: 1 }, noSleep, async () => {
      throw new HttpError(504, 'host: HTTP 504');
    }).catch((e: unknown) => e as Error);
    expect(err.message).toBe('host: HTTP 504 (after 3 tries)');
  });

  it('caps the backoff', () => {
    expect(backoffDelay({ attempts: 10, baseDelayMs: 30_000, maxDelayMs: 60_000 }, 5)).toBe(60_000);
  });
});

describe('acquire with retries', () => {
  let raw: string;
  const source = { id: 'demo', name: 'Demo source', live: 'https://example.invalid/demo.csv', format: 'csv', fixture: null } as unknown as SourceConfig;
  const ctx = (fetchImpl: typeof fetch): FetchContext => ({
    mode: 'live', rawDir: raw, repoDir: '.', contactEmail: '', timeoutMs: 1000, stamp: '20261206', log: silentLogger, fetchImpl,
    retry: { attempts: 3, baseDelayMs: 1 }, attemptLog: [], ...noSleep,
  });
  beforeAll(async () => {
    raw = await mkdtemp(path.join(os.tmpdir(), 'atlas-retry-'));
  });
  afterAll(async () => {
    await rm(raw, { recursive: true, force: true });
  });

  it('recovers from a 502 and records both tries', async () => {
    let n = 0;
    const f = (async () => (++n === 1 ? new Response('busy', { status: 502 }) : new Response('a,b\n1,2\n'))) as unknown as typeof fetch;
    const got = await acquire(source, ctx(f));
    expect(got.status).toBe('fresh');
    expect(got.attempts?.map((a) => a.ok)).toEqual([false, true]);
    expect(got.attempts?.[0]?.kind).toBe('http_server');
  });

  it('reports the kind and the real cause when every try fails', async () => {
    const f = (async () => {
      throw cut();
    }) as unknown as typeof fetch;
    const got = await acquire({ ...source, id: 'demo2' }, ctx(f));
    expect(got.status).toBe('missing');
    expect(got.failureKind).toBe('connection_cut');
    expect(got.error).toBe('terminated ← UND_ERR_SOCKET: other side closed (after 3 tries)');
    expect(got.attempts).toHaveLength(3);
  });
});

describe('fetch report', () => {
  const at = '2026-12-06T19:36:00.000Z';
  const entries: FetchReportEntry[] = [
    { id: 'osm', name: 'OpenStreetMap', status: 'missing', rows: 0, error: 'maps.mail.ru: HTTP 504 (after 3 tries)', last_refreshed: null, has_live_url: true, failureKind: 'http_server', stage: 'download',
      attempts: [{ label: 'Overpass overpass-api.de', attempt: 1, at, ms: 61_000, ok: false, error: 'overpass-api.de: HTTP 502', kind: 'http_server' }] },
    { id: 'tps_mci', name: 'TPS major crime', status: 'stale', rows: 10, error: 'only 3 valid rows (minimum 1000)', last_refreshed: '2026-12-01T00:00:00Z', has_live_url: true, failureKind: 'other', stage: 'validate', attempts: [] },
    { id: 'dur_ct', name: 'Durham tracts', status: 'ok', rows: 143, last_refreshed: at, has_live_url: true, stage: null,
      attempts: [{ label: 'dur_ct', attempt: 1, at, ms: 10, ok: false, error: 'fetch failed ← read ECONNRESET', kind: 'network' }, { label: 'dur_ct', attempt: 2, at, ms: 900, ok: true }] },
    { id: 'cmhc_rents', name: 'CMHC rents', status: 'missing', rows: 0, last_refreshed: null, has_live_url: false, stage: null, attempts: [] },
  ];

  it('explains each failed source with its cause, kind, fix and every try', () => {
    const md = renderFetchReport(entries, at);
    expect(md).toContain('1 sources loaded, 2 failed, 1 needed retries, 1 have no download link.');
    expect(md).toContain('### osm: OpenStreetMap');
    expect(md).toContain('**Kind:** http_server');
    expect(md).toContain('| Overpass overpass-api.de | 1 | 2026-12-06 19:36:00 | 61.0 s | http_server: overpass-api.de: HTTP 502 |');
    expect(md).toContain('kept the last good data from 2026-12-01');
    expect(md).toContain('**Kind:** validation (failed at the validate step)');
    expect(md).toContain('## Loaded after retries');
    expect(md).toContain('- cmhc_rents: CMHC rents');
  });

  it('writes a dated report and latest.md outside the served data folder', async () => {
    const raw = await mkdtemp(path.join(os.tmpdir(), 'atlas-report-'));
    const file = await writeFetchReport(raw, entries, at);
    expect(file).toBe(path.join(raw, '_reports', 'fetch-20261206T193600Z.md'));
    expect(await readFile(path.join(raw, '_reports', 'latest.md'), 'utf8')).toContain('### osm');
    expect(JSON.parse(await readFile(path.join(raw, '_reports', 'latest.json'), 'utf8')).sources).toHaveLength(4);
    await rm(raw, { recursive: true, force: true });
  });
});
