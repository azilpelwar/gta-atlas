/**
 * Fetch stage (SPEC.md §10.1): get each source's file into raw/{source}/{date}/ with a provenance record
 * (URL, date, checksum). A failed download falls back to the last good file and marks the source stale (E-09).
 */
import { mkdir, readdir, readFile, stat, writeFile, copyFile } from 'node:fs/promises';
import path from 'node:path';
import type { SourceConfig } from './config.js';
import { sha256, type Logger } from './util.js';
import { assertOk, describeError, classify, withRetry, type AttemptRecord, type FailureKind, type RetryPolicy } from './retry.js';

export interface Acquired {
  sourceId: string;
  file: string | null; // null = nothing available
  checksum: string | null;
  url: string;
  fetchedAt: string;
  dir: string | null; // raw/<id>/<stamp> folder, for writing the .ok marker after validation
  status: 'fresh' | 'fallback' | 'missing';
  error?: string;
  /** Live downloads: every try made for this source (for the fetch report). */
  attempts?: AttemptRecord[];
  failureKind?: FailureKind;
}

export interface FetchContext {
  mode: 'fixtures' | 'live';
  rawDir: string;
  repoDir: string;
  contactEmail: string;
  timeoutMs: number;
  stamp: string; // YYYYMMDD
  log: Logger;
  fetchImpl?: typeof fetch;
  /** Live mode: only these sources are downloaded; the rest reuse their last good file (weekly jobs). */
  only?: string[];
  /** Tries per request and backoff (PIPELINE_RETRY_*); defaults to 3 tries, 2 s then 4 s. */
  retry?: RetryPolicy;
  /** Backoff for the public Overpass servers, which are often overloaded (PIPELINE_OVERPASS_RETRY_BASE_MS). */
  overpassRetry?: RetryPolicy;
  /** Every try made in this run, appended by withRetry; acquire() slices out each source's share. */
  attemptLog?: AttemptRecord[];
  sleep?: (ms: number) => Promise<void>;
}

export const DEFAULT_RETRY: RetryPolicy = { attempts: 3, baseDelayMs: 2000 };

/** withRetry bound to the run's policy, log and attempt log. */
export function retrying<T>(ctx: FetchContext, label: string, fn: (attempt: number) => Promise<T>, policy: RetryPolicy = ctx.retry ?? DEFAULT_RETRY): Promise<T> {
  return withRetry(label, policy, { log: ctx.log, attemptLog: ctx.attemptLog, sleep: ctx.sleep }, fn);
}

function userAgent(ctx: FetchContext): string {
  // §16 Security: a clear User-Agent with a contact email.
  return `GTA-Atlas-pipeline/1.0 (non-commercial open data map${ctx.contactEmail ? `; ${ctx.contactEmail}` : ''})`;
}

async function exists(p: string): Promise<boolean> {
  try {
    await stat(p);
    return true;
  } catch {
    return false;
  }
}

/** Latest raw/<id>/<stamp> folder that passed validation (has a .ok marker). */
export async function lastGood(rawDir: string, id: string): Promise<{ dir: string; file: string; meta: RawMeta } | null> {
  const base = path.join(rawDir, id);
  if (!(await exists(base))) return null;
  const dirs = (await readdir(base)).filter((d) => /^\d{8}(-\d+)?$|^manual$/.test(d)).sort().reverse();
  for (const d of dirs) {
    const dir = path.join(base, d);
    if (!(await exists(path.join(dir, '.ok')))) continue;
    const meta = JSON.parse(await readFile(path.join(dir, 'meta.json'), 'utf8')) as RawMeta;
    return { dir, file: path.join(dir, meta.file), meta };
  }
  return null;
}

export interface RawMeta {
  url: string;
  fetched_at: string;
  checksum: string;
  file: string;
  bytes: number;
  rows?: number;
}

export async function markGood(dir: string, rows: number): Promise<void> {
  const metaPath = path.join(dir, 'meta.json');
  const meta = JSON.parse(await readFile(metaPath, 'utf8')) as RawMeta;
  meta.rows = rows;
  await writeFile(metaPath, JSON.stringify(meta, null, 2));
  await writeFile(path.join(dir, '.ok'), '');
}

export async function download(url: string, dest: string, ctx: FetchContext, label: string, init: RequestInit = {}): Promise<number> {
  const f = ctx.fetchImpl ?? fetch;
  return retrying(ctx, label, async () => {
    const res = await f(url, { ...init, signal: AbortSignal.timeout(ctx.timeoutMs), headers: { 'user-agent': userAgent(ctx), ...(init.headers ?? {}) } });
    assertOk(res, new URL(url).host);
    const buf = new Uint8Array(await res.arrayBuffer());
    if (buf.byteLength === 0) throw new Error('empty response');
    await writeFile(dest, buf);
    return buf.byteLength;
  });
}

/**
 * Resolves `discover:ckan:<package_show URL>` to the newest CSV/XLSX resource URL of a CKAN package. `match`, when
 * given, keeps only resources whose name matches it (e.g. the monthly "October 2026 English" tables, not the
 * data dictionary).
 */
export async function discoverCkan(spec: string, ctx: FetchContext, label: string, match?: RegExp): Promise<string> {
  const api = spec.replace(/^discover:ckan:/, '');
  const f = ctx.fetchImpl ?? fetch;
  const body = (await retrying(ctx, `${label} (CKAN lookup)`, async () => {
    const res = await f(api, { headers: { 'user-agent': userAgent(ctx) }, signal: AbortSignal.timeout(ctx.timeoutMs) });
    assertOk(res, 'CKAN');
    return res.json();
  })) as { result?: { resources?: { url: string; format: string; name: string; last_modified?: string; created?: string }[] } };
  // English resources only: Ontario publishes each table twice (…_en.xlsx and …_fr.xlsx, sometimes …_fr84.csv).
  const french = (r: { name: string; url: string }) => /(^|[_\-\s])(fr|french|français)\d*([_\-.\s]|$)/i.test(`${r.name} ${r.url.split('/').pop() ?? ''}`);
  const resources = (body.result?.resources ?? []).filter((r) => /csv|xlsx/i.test(r.format) && !french(r) && (!match || match.test(r.name)));
  resources.sort((a, b) => String(b.last_modified ?? b.created ?? '').localeCompare(String(a.last_modified ?? a.created ?? '')));
  const newest = resources[0];
  // Prefer a CSV published alongside the newest table, else the newest table itself.
  const pick = resources.find((r) => /csv/i.test(r.format) && String(r.last_modified ?? r.created ?? '').slice(0, 10) === String(newest?.last_modified ?? newest?.created ?? '').slice(0, 10)) ?? newest;
  if (!pick) throw new Error('no CSV/XLSX resource in CKAN package');
  return pick.url;
}

function extFor(source: SourceConfig): string {
  switch (source.format) {
    case 'geojson':
      return 'geojson';
    case 'xlsx_profile':
      return 'xlsx';
    case 'overpass':
    case 'arcgis_census':
      return 'json';
    case 'geotiff':
      return 'tif';
    default:
      return 'csv';
  }
}

export async function acquire(source: SourceConfig, ctx: FetchContext, fetchLive?: (dest: string) => Promise<string>): Promise<Acquired> {
  const fetchedAt = new Date().toISOString();
  if (ctx.mode === 'fixtures') {
    if (!source.fixture) return { sourceId: source.id, file: null, checksum: null, url: '', fetchedAt, dir: null, status: 'missing' };
    const file = path.resolve(ctx.repoDir, source.fixture);
    const checksum = sha256(await readFile(file));
    return { sourceId: source.id, file, checksum, url: `fixture:${source.fixture}`, fetchedAt: '2026-12-05T00:00:00.000Z', dir: null, status: 'fresh' };
  }

  // Live mode: a manual drop-in folder wins when there is no download URL.
  if (!source.live) {
    const manual = path.join(ctx.rawDir, source.id, 'manual');
    if (await exists(manual)) {
      const files = (await readdir(manual)).filter((f) => !f.startsWith('.') && f !== 'meta.json').sort();
      const latest = files.at(-1);
      if (latest) {
        const file = path.join(manual, latest);
        const checksum = sha256(await readFile(file));
        await writeFile(path.join(manual, 'meta.json'), JSON.stringify({ url: 'manual', fetched_at: fetchedAt, checksum, file: latest, bytes: (await stat(file)).size }, null, 2));
        return { sourceId: source.id, file, checksum, url: 'manual', fetchedAt, dir: manual, status: 'fresh' };
      }
    }
    return { sourceId: source.id, file: null, checksum: null, url: '', fetchedAt, dir: null, status: 'missing' };
  }

  if (ctx.only && !ctx.only.includes(source.id)) {
    const prev = await lastGood(ctx.rawDir, source.id);
    if (prev) return { sourceId: source.id, file: prev.file, checksum: prev.meta.checksum, url: prev.meta.url, fetchedAt: prev.meta.fetched_at, dir: prev.dir, status: 'fresh' };
  }

  const base = path.join(ctx.rawDir, source.id);
  let stamp = ctx.stamp;
  for (let n = 2; await exists(path.join(base, stamp)); n++) stamp = `${ctx.stamp}-${n}`;
  const dir = path.join(base, stamp);
  await mkdir(dir, { recursive: true });
  const fileName = `${source.id}.${extFor(source)}`;
  const dest = path.join(dir, fileName);
  ctx.attemptLog ??= [];
  const from = ctx.attemptLog.length;
  const attempts = () => ctx.attemptLog!.slice(from);
  try {
    let url = source.live;
    if (fetchLive) url = await fetchLive(dest);
    else {
      if (url.startsWith('discover:ckan:')) url = await discoverCkan(url, ctx, source.id);
      await download(url, dest, ctx, source.id);
    }
    const bytes = await readFile(dest);
    const checksum = sha256(bytes);
    const meta: RawMeta = { url, fetched_at: fetchedAt, checksum, file: fileName, bytes: bytes.byteLength };
    await writeFile(path.join(dir, 'meta.json'), JSON.stringify(meta, null, 2));
    return { sourceId: source.id, file: dest, checksum, url, fetchedAt, dir, status: 'fresh', attempts: attempts() };
  } catch (err) {
    const message = describeError(err);
    const failureKind = (err as { kind?: FailureKind }).kind ?? classify(err);
    ctx.log.warn('fetch failed, using last good file', { source: source.id, kind: failureKind, error: message });
    const good = await lastGood(ctx.rawDir, source.id);
    const failed = { error: message, failureKind, attempts: attempts() };
    if (!good) return { sourceId: source.id, file: null, checksum: null, url: source.live, fetchedAt, dir: null, status: 'missing', ...failed };
    return { sourceId: source.id, file: good.file, checksum: good.meta.checksum, url: good.meta.url, fetchedAt: good.meta.fetched_at, dir: null, status: 'fallback', ...failed };
  }
}

export async function copyInto(src: string, destDir: string): Promise<string> {
  await mkdir(destDir, { recursive: true });
  const dest = path.join(destDir, path.basename(src));
  await copyFile(src, dest);
  return dest;
}
