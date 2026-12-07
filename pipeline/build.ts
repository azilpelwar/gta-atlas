/**
 * One full pipeline run (SPEC.md §10): fetch → validate → load → transform → build → publish (staged) → report.
 * The live version is never touched until `approve` runs, so a failed run leaves the site unchanged (AC-20).
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import pg from 'pg';
import { loadPipelineConfig, type PipelineConfig, type SourceConfig } from './config.js';
import { acquire, discoverCkan, download, lastGood, markGood, retrying, type FetchContext } from './fetch.js';
import { assertOk, realSleep, type AttemptRecord, type FailureKind, type RetryPolicy } from './retry.js';
import { writeFetchReport, type FetchReportEntry } from './report.js';
import { checkQuality } from './quality.js';
import { parseSource, readCsv, readTable, type Parsed } from './sources/parse.js';
import { privateSchoolRows, privateSchoolsCsv } from './sources/private-schools.js';
import { broadbandBlocksCsv } from './sources/broadband.js';
import { stationsCsv, stationsFromGtfs, type StationRow } from './sources/gtfs.js';
import { overpassQuery } from './sources/overpass.js';
import { geocodeRows, geocodedCsv, photonLookup, readChildcareXlsx } from './sources/geocoded.js';
import { indexStaging, resetStaging, stageParsed } from './stage.js';
import {
  buildAccessMetrics,
  buildAreas,
  buildCensusMetrics,
  buildEnvironmentMetrics,
  buildPoisAndOverlays,
  buildSafetyMetrics,
  fillMissing,
  markLowConfidence,
  blankMissingSourceMetrics,
  blankOutsideOsmExtent,
  blankOutsideSourceCities,
  fillAreasFromTracts,
  scoreLayers,
} from './transforms.js';
import { buildMeta, metricCatalogue, type SourceStatus } from './meta.js';
import { buildTiles } from './build/tiles.js';
import { buildDistricts } from './build/districts.js';
import { writeAreaPages } from './build/pages.js';
import { approve, discard, liveVersion, nextVersionId, prune } from './versions.js';
import { PublicationBlocked } from './audit/gate.js';
import type { Expectations } from './audit/spec-check.js';
import { loadAreaRecords } from '../src/modules/areas/record.js';
import { createMailer, type Mailer } from '../src/lib/mailer.js';
import { sha256, todayStamp, type Logger, consoleLogger } from './util.js';

export interface BuildOptions {
  databaseUrl: string;
  mode: 'fixtures' | 'live';
  repoDir: string;
  configDir: string;
  dataDir: string;
  rawDir: string;
  contactEmail?: string;
  timeoutMs?: number;
  autoApprove?: boolean;
  keepVersions?: number;
  siteUrl?: string;
  only?: string[]; // limit to these source ids (others reuse their last good file)
  stamp?: string;
  builtAt?: string;
  log?: Logger;
  mailer?: Mailer;
  fetchImpl?: typeof fetch;
  /** Tries per request and backoff for downloads (PIPELINE_RETRY_ATTEMPTS, PIPELINE_RETRY_BASE_MS). */
  retry?: RetryPolicy;
  /** Backoff between rounds over the Overpass mirrors (PIPELINE_OVERPASS_RETRY_BASE_MS). */
  overpassRetry?: RetryPolicy;
  /** Tests pass a no-op so backoff waits don't slow the suite. */
  sleep?: (ms: number) => Promise<void>;
  configOverride?: (cfg: PipelineConfig) => PipelineConfig;
  /** Tests: run the publication gate on a fixture build too, and/or with these expectations (D-172). */
  forceGate?: boolean;
  gateExpectations?: Expectations;
}

export interface BuildResult {
  /** blocked: built and staged, but the publication gate found unaccepted spec gaps, so the live version stayed. */
  status: 'staged' | 'live' | 'no_change' | 'failed' | 'blocked';
  version: string | null;
  sources: SourceStatus[];
  alerts: string[];
  tiles?: Record<string, string>;
  pages?: number;
  contentHash?: string;
  error?: string;
  /** Path of this run's fetch report (raw/_reports/…md), written for every live build. */
  fetchReport?: string;
}

const ROLE_ORDER = ['boundary', 'census', 'incidents', 'pois', 'parks', 'osm', 'overlays', 'coverage', 'zones', 'grid'];

/**
 * StatCan census profile API: one request per batch of characteristics, for every tract in Canada (the API has no
 * geography filter that works on CT prefixes), written as one CSV. `live` is the dataflow base URL.
 */
function statcanFetcher(source: SourceConfig, base: string, ctx: FetchContext) {
  const ua = `GTA-Atlas-pipeline/1.0${ctx.contactEmail ? ` (${ctx.contactEmail})` : ''}`;
  return async (dest: string): Promise<string> => {
    // Characteristic ids are the numbers in each spec, after dropping a share's trailing "* 100" multiplier.
    const ids = [...new Set(Object.values(source.census_keys ?? {}).flatMap((spec) => spec.replace(/\*\s*100\s*$/, '').match(/\d+/g) ?? []))].sort((a, b) => Number(a) - Number(b));
    const parts: string[] = [];
    const chunks = Math.ceil(ids.length / 8);
    for (let i = 0; i < ids.length; i += 8) {
      const url = `${base.replace(/\/$/, '')}/A5..1.${ids.slice(i, i + 8).join('+')}.1`;
      // Each request returns every tract in Canada (several MB), so a dropped connection mid-body is the usual failure.
      const text = await retrying(ctx, `${source.id} request ${i / 8 + 1}/${chunks}`, async () => {
        const res = await (ctx.fetchImpl ?? fetch)(url, {
          // Node's fetch sends accept-language: *, which this API rejects with HTTP 500; ask for English.
          headers: { accept: 'application/vnd.sdmx.data+csv;version=1.0.0', 'accept-language': 'en', 'user-agent': ua },
          signal: AbortSignal.timeout(Math.max(ctx.timeoutMs, 180_000)),
        });
        assertOk(res, `StatCan API request ${i / 8 + 1}/${chunks}`);
        return res.text();
      });
      // The API returns every tract in Canada; keep only the tracts of the configured CMAs so the raw file stays
      // small (a line whose column count doesn't match the header is kept for the parser to judge).
      const lines = text.replace(/\r\n?/g, '\n').trimEnd().split('\n');
      const header = lines[0] ?? '';
      const geoCol = header.split(',').indexOf('ALT_GEO_CODE');
      const prefixes = source.ct_prefixes ?? [];
      const keep = lines.slice(1).filter((line) => {
        if (geoCol < 0 || prefixes.length === 0) return true;
        const cols = line.split(',');
        if (cols.length !== header.split(',').length) return true;
        return prefixes.some((p) => (cols[geoCol] ?? '').startsWith(p));
      });
      parts.push(...(parts.length === 0 ? [header, ...keep] : keep));
    }
    await writeFile(dest, parts.join('\n') + '\n');
    return base;
  };
}

/**
 * ArcGIS FeatureServer query returning GeoJSON, fetched with resultOffset pages (servers cap a page at 1–2k rows)
 * and written as one FeatureCollection. Stops when the server stops reporting more rows; at most 200 pages.
 */
function arcgisPagedFetcher(url: string, ctx: FetchContext) {
  return async (dest: string): Promise<string> => {
    const features: unknown[] = [];
    const page = 2000;
    // The offset advances by the rows actually returned: a server may cap a page below the size asked for.
    let offset = 0;
    for (let i = 0; i < 200; i++) {
      const u = new URL(url);
      u.searchParams.set('resultOffset', String(offset));
      u.searchParams.set('resultRecordCount', String(page));
      if (!u.searchParams.has('orderByFields')) u.searchParams.set('orderByFields', 'OBJECTID');
      const json = (await retrying(ctx, `${new URL(url).host} page ${i + 1}`, async () => {
        const res = await (ctx.fetchImpl ?? fetch)(u.toString(), {
          headers: { 'user-agent': 'GTA-Atlas-pipeline/1.0' },
          signal: AbortSignal.timeout(Math.max(ctx.timeoutMs, 120_000)),
        });
        assertOk(res, 'ArcGIS');
        return res.json();
      })) as { features?: unknown[]; exceededTransferLimit?: boolean; properties?: { exceededTransferLimit?: boolean }; error?: { message?: string } };
      if (json.error || !Array.isArray(json.features)) throw new Error(`ArcGIS error: ${json.error?.message ?? 'no features array'}`);
      features.push(...json.features);
      offset += json.features.length;
      const more = json.exceededTransferLimit ?? json.properties?.exceededTransferLimit ?? json.features.length >= page;
      if (!more || json.features.length === 0) break;
    }
    await writeFile(dest, JSON.stringify({ type: 'FeatureCollection', features }));
    return url;
  };
}

/**
 * XLSX of addresses → geocoded CSV (D-159). The geocoder cache lives beside the source's raw files
 * (raw/<id>/geocode-cache.json) so each monthly refresh only looks up new addresses. GEOCODER_URL picks the
 * Photon-compatible endpoint; PIPELINE_GEOCODE_DELAY_MS spaces new lookups (default 1.1 s, fair use).
 */
function geocodedXlsxFetcher(source: SourceConfig, spec: NonNullable<SourceConfig['geocode_xlsx']>, ctx: FetchContext) {
  return async (dest: string): Promise<string> => {
    const live = source.live!;
    const url = live.startsWith('discover:ckan:') ? await discoverCkan(live, ctx, source.id, spec.ckan_match ? new RegExp(spec.ckan_match, 'i') : undefined) : live;
    const xlsx = `${dest}.xlsx`;
    await download(url, xlsx, ctx, source.id);
    const rows = await readChildcareXlsx(xlsx, spec.municipalities);
    const lookupOpts = {
      url: process.env.GEOCODER_URL ?? 'https://photon.komoot.io/api',
      delayMs: Number(process.env.PIPELINE_GEOCODE_DELAY_MS ?? 1100),
      box: { min_lat: 43.3, max_lat: 44.6, min_lng: -80.3, max_lng: -78.4 },
      fetchImpl: ctx.fetchImpl,
      sleep: ctx.sleep,
      log: ctx.log,
    };
    const geocoded = await geocodeRows(rows, path.join(ctx.rawDir, source.id, 'geocode-cache.json'), lookupOpts, (q, o) =>
      retrying(ctx, `${source.id} geocoder`, () => photonLookup(q, o)),
    );
    await writeFile(dest, geocodedCsv(geocoded));
    return url;
  };
}

/**
 * Ontario private schools (D-180): the site list (with coordinates) joined to the contact list (website, OSSD
 * credits) by School Number, kept inside the GTA box, written as one CSV (pipeline/sources/private-schools.ts).
 */
function privateSchoolsFetcher(source: SourceConfig, spec: NonNullable<SourceConfig['private_schools']>, ctx: FetchContext) {
  const resolve = (live: string, match?: string) =>
    live.startsWith('discover:ckan:') ? discoverCkan(live, ctx, source.id, match ? new RegExp(match, 'i') : undefined) : Promise.resolve(live);
  return async (dest: string): Promise<string> => {
    const url = await resolve(source.live!, spec.ckan_match);
    const contactsUrl = await resolve(spec.contacts, spec.contacts_match);
    const ext = (u: string) => (/\.xlsx($|\?)/i.test(u) ? 'xlsx' : 'csv');
    const locFile = `${dest}.locations.${ext(url)}`;
    const contactFile = `${dest}.contacts.${ext(contactsUrl)}`;
    await download(url, locFile, ctx, source.id);
    await download(contactsUrl, contactFile, ctx, source.id);
    const rows = privateSchoolRows(await readTable(locFile), await readTable(contactFile), { min_lat: 43.3, max_lat: 44.6, min_lng: -80.3, max_lng: -78.4 });
    await writeFile(dest, privateSchoolsCsv(rows));
    return url;
  };
}

/**
 * CSV without coordinates (e.g. Toronto building permits, which carry only an address point id): fetch the CSV,
 * fetch the reference points, and write the CSV back with `lat`/`lng` columns. Rows whose key has no point keep
 * empty coordinates and are dropped by validation.
 */
function joinPointsFetcher(url: string, join: { url: string; key: string; ref_key: string }, ctx: FetchContext) {
  const get = (u: string): Promise<string> =>
    retrying(ctx, new URL(u).host, async () => {
      const res = await (ctx.fetchImpl ?? fetch)(u, { headers: { 'user-agent': 'GTA-Atlas-pipeline/1.0' }, signal: AbortSignal.timeout(Math.max(ctx.timeoutMs, 300_000)) });
      assertOk(res, new URL(u).host);
      return res.text();
    });
  return async (dest: string): Promise<string> => {
    const rows = readCsv(await get(url));
    const points = new Map<string, [number, number]>();
    for (const r of readCsv(await get(join.url))) {
      try {
        const g = JSON.parse(r.geometry ?? '') as { type?: string; coordinates?: number[] };
        const [x, y] = g.coordinates ?? [];
        if (g.type === 'Point' && Number.isFinite(x) && Number.isFinite(y)) points.set(String(r[join.ref_key] ?? '').trim(), [x as number, y as number]);
      } catch {
        // a row without a readable point is skipped
      }
    }
    const header = [...Object.keys(rows[0] ?? {}).filter((k) => k !== 'lat' && k !== 'lng'), 'lat', 'lng'];
    const q = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const lines = [header.map(q).join(',')];
    for (const r of rows) {
      const pt = points.get(String(r[join.key] ?? '').trim());
      lines.push(header.map((h) => q(h === 'lat' ? (pt?.[1] ?? '') : h === 'lng' ? (pt?.[0] ?? '') : r[h])).join(','));
    }
    await writeFile(dest, lines.join('\n') + '\n');
    return url;
  };
}

/**
 * GTFS feeds → one CSV of rapid stations and frequent stops (pipeline/sources/gtfs.ts). Each feed is retried on its
 * own; any feed still failing fails the source, and the error names the feed.
 */
function gtfsFetcher(feeds: NonNullable<SourceConfig['gtfs_feeds']>, ctx: FetchContext) {
  return async (dest: string): Promise<string> => {
    const rows: StationRow[] = [];
    for (const feed of feeds) {
      const zip = await retrying(ctx, `GTFS ${feed.id}`, async () => {
        const res = await (ctx.fetchImpl ?? fetch)(feed.url, { headers: { 'user-agent': 'GTA-Atlas-pipeline/1.0' }, signal: AbortSignal.timeout(Math.max(ctx.timeoutMs, 300_000)) });
        assertOk(res, `GTFS ${feed.id}`);
        return Buffer.from(await res.arrayBuffer());
      }).catch((err: Error) => {
        throw Object.assign(new Error(`GTFS ${feed.id} (${new URL(feed.url).host}): ${err.message}`, { cause: err }), { kind: (err as { kind?: FailureKind }).kind });
      });
      rows.push(...stationsFromGtfs(feed, zip));
    }
    await writeFile(dest, stationsCsv(rows));
    return feeds.map((f) => new URL(f.url).host).join(', ');
  };
}

/** ISED National Broadband Data: two national zips (~400 MB together) → one CSV of GTA dissemination blocks. */
function isedFetcher(urls: NonNullable<SourceConfig['ised_nbd']>, ctx: FetchContext) {
  const get = (u: string): Promise<Buffer> =>
    retrying(ctx, `ISED ${u.split('/').pop()}`, async () => {
      const res = await (ctx.fetchImpl ?? fetch)(u, { headers: { 'user-agent': 'GTA-Atlas-pipeline/1.0' }, signal: AbortSignal.timeout(Math.max(ctx.timeoutMs, 900_000)) });
      assertOk(res, 'ISED');
      return Buffer.from(await res.arrayBuffer());
    });
  return async (dest: string): Promise<string> => {
    const box = { min_lat: 43.4, max_lat: 44.5, min_lng: -80.1, max_lng: -78.6 };
    await writeFile(dest, broadbandBlocksCsv(await get(urls.phh_url), await get(urls.speeds_url), box));
    return urls.speeds_url;
  };
}

interface FetchTrace {
  attempts: AttemptRecord[];
  failureKind?: FailureKind;
  stage: 'download' | 'validate' | null; // where it failed, if it did
}

async function acquireAndParse(source: SourceConfig, cfg: PipelineConfig, ctx: FetchContext): Promise<{ parsed: Parsed | null; status: SourceStatus; trace: FetchTrace }> {
  const maxChange = source.max_change ?? cfg.sourceDefaults.max_change;
  const fetchLive =
    ctx.mode === 'live' && source.format === 'statcan_sdmx' && source.live
      ? statcanFetcher(source, source.live, ctx)
      : ctx.mode === 'live' && source.live === 'ised_nbd' && source.ised_nbd
      ? isedFetcher(source.ised_nbd, ctx)
      : ctx.mode === 'live' && source.live === 'gtfs' && source.gtfs_feeds
      ? gtfsFetcher(source.gtfs_feeds, ctx)
      : ctx.mode === 'live' && source.join_points && source.live
      ? joinPointsFetcher(source.live, source.join_points, ctx)
      : ctx.mode === 'live' && source.geocode_xlsx && source.live
      ? geocodedXlsxFetcher(source, source.geocode_xlsx, ctx)
      : ctx.mode === 'live' && source.private_schools && source.live
      ? privateSchoolsFetcher(source, source.private_schools, ctx)
      : ctx.mode === 'live' && source.arcgis_paged && source.live
      ? arcgisPagedFetcher(source.live, ctx)
      : ctx.mode === 'live' && source.live === 'overpass'
      ? async (dest: string) => {
          // OVERPASS_URL may list several endpoints (comma-separated). Each round tries every mirror once; rounds are
          // spaced by the Overpass backoff (30 s, 60 s, ...) because the public servers shed load with 502/504.
          const endpoints = (process.env.OVERPASS_URL ?? 'https://overpass-api.de/api/interpreter,https://maps.mail.ru/osm/tools/overpass/api/interpreter').split(',').map((e) => e.trim()).filter(Boolean);
          const policy = ctx.overpassRetry ?? { attempts: ctx.retry?.attempts ?? 3, baseDelayMs: 30_000 };
          return retrying(ctx, 'Overpass (all mirrors)', async () => {
            let last: unknown;
            for (const endpoint of endpoints) {
              try {
                return await retrying(ctx, `Overpass ${new URL(endpoint).host}`, async () => {
                  const res = await (ctx.fetchImpl ?? fetch)(endpoint, {
                    method: 'POST',
                    headers: { 'content-type': 'application/x-www-form-urlencoded', 'user-agent': 'GTA-Atlas-pipeline/1.0' },
                    body: `data=${encodeURIComponent(overpassQuery())}`,
                    signal: AbortSignal.timeout(600_000),
                  });
                  assertOk(res, new URL(endpoint).host);
                  await writeFile(dest, new Uint8Array(await res.arrayBuffer()));
                  return endpoint;
                }, { attempts: 1, baseDelayMs: 0 });
              } catch (err) {
                last = err;
              }
            }
            throw last;
          }, policy);
        }
      : undefined;
  const got = await acquire(source, ctx, fetchLive);
  const base: SourceStatus = { id: source.id, status: 'missing', last_refreshed: null, checksum: null, url: got.url, rows: 0, error: got.error };
  const trace: FetchTrace = { attempts: got.attempts ?? [], failureKind: got.failureKind, stage: got.error ? 'download' : null };
  if (!got.file) return { parsed: null, status: base, trace };

  const tryParse = async (file: string) => {
    const parsed = await parseSource(source, file);
    if (ctx.mode === 'live' && parsed.rows < source.min_rows) throw new Error(`only ${parsed.rows} valid rows (minimum ${source.min_rows})`);
    return parsed;
  };
  try {
    const parsed = await tryParse(got.file);
    // §10.2: row count vs last good run; a change over ±20% stops this source (E-10).
    if (ctx.mode === 'live' && got.status === 'fresh') {
      const prev = await lastGood(ctx.rawDir, source.id);
      if (prev && got.dir !== prev.dir) {
        // The last good file is re-read with today's config, so a change to the source's mapping (more census keys,
        // a new field) doesn't trip the guard; only a change in the publisher's data does.
        const prevRows = await parseSource(source, prev.file).then((p) => p.rows, () => prev.meta.rows ?? 0);
        if (prevRows && Math.abs(parsed.rows - prevRows) / prevRows > maxChange) {
          throw new Error(`row count changed from ${prevRows} to ${parsed.rows} (more than ${Math.round(maxChange * 100)}%)`);
        }
      }
      if (got.dir) await markGood(got.dir, parsed.rows);
    }
    return {
      parsed,
      status: { ...base, status: got.status === 'fallback' ? 'stale' : 'ok', last_refreshed: got.fetchedAt, checksum: got.checksum, rows: parsed.rows },
      trace,
    };
  } catch (err) {
    const message = (err as Error).message;
    if (ctx.mode === 'fixtures') throw new Error(`${source.id}: ${message}`, { cause: err });
    const prev = await lastGood(ctx.rawDir, source.id);
    const failed: FetchTrace = { ...trace, failureKind: 'other', stage: 'validate' };
    if (prev && prev.file !== got.file) {
      const parsed = await tryParse(prev.file);
      return { parsed, status: { ...base, status: 'stale', last_refreshed: prev.meta.fetched_at, checksum: prev.meta.checksum, rows: parsed.rows, error: message }, trace: failed };
    }
    return { parsed: null, status: { ...base, status: 'missing', error: message }, trace: failed };
  }
}

async function contentHash(db: pg.ClientBase, v: string, dir: string, meta: Record<string, unknown>): Promise<string> {
  const r = await db.query<{ h: string }>(
    `SELECT md5(
        coalesce((SELECT string_agg(concat_ws('|', id, unit, city, name, parent_id, population, md5(ST_AsBinary(geom))), ',' ORDER BY id) FROM areas WHERE version = $1), '') ||
        coalesce((SELECT string_agg(concat_ws('|', area_id, metric_id, value, pct_city, class, status, year, source_id), ',' ORDER BY area_id, metric_id) FROM area_metrics WHERE version = $1), '') ||
        coalesce((SELECT string_agg(concat_ws('|', area_id, breakdown_id, items::text, status), ',' ORDER BY area_id, breakdown_id) FROM area_breakdowns WHERE version = $1), '') ||
        coalesce((SELECT string_agg(concat_ws('|', id, type, name, attrs::text, md5(ST_AsBinary(geom))), ',' ORDER BY id) FROM pois WHERE version = $1), '') ||
        coalesce((SELECT string_agg(concat_ws('|', id, type, label, md5(ST_AsBinary(geom))), ',' ORDER BY id) FROM overlays WHERE version = $1), '')
      ) AS h`,
    [v],
  );
  const tiles = await Promise.all(['areas', 'points', 'overlays', 'heat'].map((t) => readFile(path.join(dir, `${t}.pmtiles`)).then(sha256)));
  // Meta minus what changes every build: a config or code change that alters the manifest is a real change.
  const { version: _v, built_at: _b, tiles: _t, ...stable } = meta;
  return sha256(`${r.rows[0]!.h}|${tiles.join('|')}|${sha256(JSON.stringify(stable))}`);
}

export async function runBuild(opts: BuildOptions): Promise<BuildResult> {
  const log = opts.log ?? consoleLogger;
  const mailer = opts.mailer ?? createMailer({ MAILER: 'console', SMTP_URL: '', ALERT_EMAIL_TO: '', ALERT_EMAIL_FROM: '' });
  let cfg = await loadPipelineConfig(opts.configDir);
  if (opts.configOverride) cfg = opts.configOverride(cfg);
  const stamp = opts.stamp ?? todayStamp();
  const ctx: FetchContext = {
    mode: opts.mode,
    rawDir: opts.rawDir,
    repoDir: opts.repoDir,
    contactEmail: opts.contactEmail ?? '',
    timeoutMs: opts.timeoutMs ?? cfg.sourceDefaults.timeout_ms,
    stamp,
    log,
    fetchImpl: opts.fetchImpl,
    only: opts.only,
    retry: opts.retry,
    overpassRetry: opts.overpassRetry,
    attemptLog: [],
    sleep: opts.sleep ?? realSleep,
  };
  const sources = cfg.sources.filter((s) => s.enabled).sort((a, b) => ROLE_ORDER.indexOf(a.role) - ROLE_ORDER.indexOf(b.role));
  const statuses: SourceStatus[] = [];
  const parsedBySource = new Map<string, Parsed>();
  const alerts: string[] = [];
  const reportEntries: FetchReportEntry[] = [];

  for (const s of sources) {
    log.info('source', { id: s.id });
    const { parsed, status, trace } = await acquireAndParse(s, cfg, ctx);
    statuses.push(status);
    reportEntries.push({ id: s.id, name: s.name, status: status.status, rows: status.rows, error: status.error, last_refreshed: status.last_refreshed, has_live_url: Boolean(s.live), ...trace });
    if (parsed) parsedBySource.set(s.id, parsed);
    // A discovered file names its school year (…2024_25…): use it as the period shown next to the numbers.
    if (s.period && opts.mode === 'live' && status.url) {
      const m = /(20\d\d)[_-](\d\d)(?!\d)/.exec(status.url.split('/').pop() ?? '');
      if (m) s.period = `${m[1]}-20${m[2]}`;
    }
    if (status.status === 'stale') alerts.push(`${s.id}: refresh failed (${status.error}); using the last good data from ${status.last_refreshed?.slice(0, 10)}`);
    if (status.status === 'missing' && opts.mode === 'live' && (s.live || status.error)) alerts.push(`${s.id}: no data available${status.error ? ` (${status.error})` : ''}`);
  }
  // Written before anything can stop the build, so a failed run still says why each source failed.
  let fetchReport: string | undefined;
  if (opts.mode === 'live') {
    fetchReport = await writeFetchReport(opts.rawDir, reportEntries, opts.builtAt ?? new Date().toISOString()).catch((err: Error) => {
      log.warn('could not write the fetch report', { error: err.message });
      return undefined;
    });
    if (fetchReport) log.info('fetch report written', { path: fetchReport });
  }
  const reportNote = fetchReport ? `\n\nWhy sources failed, with every try: ${fetchReport}` : '';
  const boundaries = ['tor_nbhd', 'mis_area'].filter((id) => !parsedBySource.has(id));
  if (boundaries.length) {
    const error = `required boundary source(s) missing: ${boundaries.join(', ')}`;
    await mailer.send({ subject: 'GTA Atlas pipeline failed', text: error + reportNote });
    return { status: 'failed', version: null, sources: statuses, alerts: [...alerts, error], error, fetchReport };
  }

  const pool = new pg.Pool({ connectionString: opts.databaseUrl, max: 2, statement_timeout: 0 });
  const db = await pool.connect();
  let version: string | null = null;
  try {
    await db.query(`SET statement_timeout = 0`);
    await resetStaging(db);
    for (const s of sources) {
      const p = parsedBySource.get(s.id);
      if (p) await stageParsed(db, s.id, p, s.boundary_version);
    }
    await indexStaging(db);

    version = await nextVersionId(db, stamp);
    const builtAt = opts.builtAt ?? new Date().toISOString();
    await db.query(`INSERT INTO data_versions (version, built_at, status, content_hash) VALUES ($1, $2, 'staged', 'pending')`, [version, builtAt]);
    log.info('building version', { version });
    await buildAreas(db, version);
    await buildPoisAndOverlays(db, version, cfg);
    await buildCensusMetrics(db, version, cfg);
    await fillAreasFromTracts(db, version);
    const periods = await buildSafetyMetrics(db, version, cfg);
    await buildAccessMetrics(db, version, cfg);
    await buildEnvironmentMetrics(db, version, cfg);
    await fillMissing(db, version, cfg);
    await markLowConfidence(db, version, cfg);
    // A metric whose every source failed to load has nothing real behind it: its zeros would read as facts
    // (e.g. "0% in a flood plain"), so it becomes not_available instead (D-127).
    const missingSources = statuses.filter((s) => s.status === 'missing').map((s) => s.id);
    if (missingSources.length) await blankMissingSourceMetrics(db, version, missingSources);
    await blankOutsideOsmExtent(db, version);
    if (opts.mode === 'live') await blankOutsideSourceCities(db, version, cfg);
    // Layers whose source is stale are marked so the legend can say "Last updated {date}" (E-09).
    const staleSources = statuses.filter((s) => s.status === 'stale').map((s) => s.id);
    if (staleSources.length) {
      await db.query(`UPDATE area_metrics SET status = 'stale' WHERE version = $1 AND status = 'ok' AND source_id = ANY($2::text[])`, [version, staleSources]);
    }
    // Quality gates (D-161): raw census-code names and per-city coverage drops vs the live version hold the build.
    const liveBefore = await liveVersion(db);
    const quality = await checkQuality(db, version, opts.mode === 'live' ? (liveBefore?.version ?? null) : null, {
      maxDrop: Number(process.env.PIPELINE_MAX_COVERAGE_DROP ?? 0.1),
    });
    alerts.push(...quality.alerts);
    if (quality.hold) log.warn('quality gate: version held for review', { raw_names: quality.raw_names.length, regressions: quality.coverage_regressions.length });
    const scores = await scoreLayers(db, version, cfg);
    const districts = await buildDistricts(db, version, cfg);
    const meta = await buildMeta(db, version, cfg, scores, statuses, builtAt, districts.classes);

    const dir = path.join(opts.dataDir, version);
    await mkdir(dir, { recursive: true });
    const tiles = await buildTiles(db, version, cfg, dir, { periods: { crime: periods.crimeYears, ksi: periods.ksiYears } });
    const ids = (await db.query<{ id: string }>(`SELECT id FROM areas WHERE version = $1 ORDER BY id`, [version])).rows.map((r) => r.id);
    const catalogue = metricCatalogue(cfg);
    const records = [];
    for (let i = 0; i < ids.length; i += 200) records.push(...(await loadAreaRecords(db, version, ids.slice(i, i + 200), catalogue, cfg.layers.scoring.low_conf_population)));
    await mkdir(path.join(dir, 'areas'), { recursive: true });
    for (const r of records) await writeFile(path.join(dir, 'areas', `${r.id}.json`), JSON.stringify({ ...r, updated: undefined }));
    // "View as table" and the no-WebGL list (D-122): one compact row per display area, served next to the tiles.
    const table = records
      .filter((r) => r.unit === 'tor_nbhd' || r.unit === 'mis_area')
      .map((r) => ({
        id: r.id, name: r.name, city: r.city, unit: r.unit, slug: r.slug, population: r.population,
        v: Object.fromEntries(Object.entries(r.metrics).map(([k, m]) => [k, m.value])),
        p: Object.fromEntries(Object.entries(r.metrics).filter(([, m]) => m.pct_city !== null).map(([k, m]) => [k, m.pct_city])),
        s: Object.fromEntries(Object.entries(r.metrics).filter(([, m]) => m.status !== 'ok').map(([k, m]) => [k, m.status])),
      }));
    await writeFile(path.join(dir, 'table.json'), JSON.stringify(table));
    const sourceNames = Object.fromEntries(cfg.sources.map((s) => [s.id, `${s.publisher}: ${s.name}`]));
    const pages = await writeAreaPages(dir, records, opts.siteUrl ?? 'https://atlas.zilpelwar.com', sourceNames);

    const hash = await contentHash(db, version, dir, meta as unknown as Record<string, unknown>);
    const live = await liveVersion(db);
    if (live && live.content_hash === hash) {
      await discard(db, opts.dataDir, version);
      log.info('no change since the live version', { live: live.version });
      return { status: 'no_change', version: live.version, sources: statuses, alerts, contentHash: hash, fetchReport };
    }
    const report = { mode: opts.mode, sources: statuses, alerts, tiles, pages, areas: ids.length, quality };
    await db.query(`UPDATE data_versions SET content_hash = $2, meta = $3, report = $4, census_years = $5 WHERE version = $1`, [version, hash, meta, report, meta.census_years]);
    await writeFile(path.join(dir, 'meta.json'), JSON.stringify(meta));

    let status: BuildResult['status'] = 'staged';
    if (opts.autoApprove && quality.hold) {
      alerts.push(`quality: version ${version} was not approved automatically; review the alerts above, then run \`approve ${version}\` or fix the source`);
    } else if (opts.autoApprove) {
      try {
        await approve(pool, opts.dataDir, version, { repoDir: opts.repoDir, expectations: opts.gateExpectations, forceGate: opts.forceGate });
        status = 'live';
      } catch (err) {
        if (!(err instanceof PublicationBlocked)) throw err;
        status = 'blocked';
        alerts.push(err.message);
        log.warn('publication blocked by the spec check', { version, gaps: err.result.blocking.length });
      }
    }
    await prune(db, opts.dataDir, opts.keepVersions ?? 5);
    const summary = `Version ${version} ${status}. ${ids.length} areas, ${pages} area pages.\n\nSources:\n${statuses.map((s) => `- ${s.id}: ${s.status}${s.rows ? ` (${s.rows} rows)` : ''}${s.error ? ` — ${s.error}` : ''}`).join('\n')}${alerts.length ? `\n\nAlerts:\n${alerts.map((a) => `- ${a}`).join('\n')}` : ''}`;
    await mailer.send({ subject: `GTA Atlas data ${version}: ${status}${alerts.length ? ` with ${alerts.length} alert(s)` : ''}`, text: summary + reportNote });
    return { status, version, sources: statuses, alerts, tiles, pages, contentHash: hash, fetchReport };
  } catch (err) {
    const error = (err as Error).message;
    log.error('build failed', { error, version });
    if (version) await discard(db, opts.dataDir, version).catch(() => undefined);
    await mailer.send({ subject: 'GTA Atlas pipeline failed', text: `${error}\n\nThe live version was not changed.${reportNote}` }).catch(() => undefined);
    return { status: 'failed', version: null, sources: statuses, alerts: [...alerts, error], error, fetchReport };
  } finally {
    db.release();
    await pool.end();
  }
}
