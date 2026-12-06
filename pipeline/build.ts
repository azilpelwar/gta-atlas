/**
 * One full pipeline run (SPEC.md §10): fetch → validate → load → transform → build → publish (staged) → report.
 * The live version is never touched until `approve` runs, so a failed run leaves the site unchanged (AC-20).
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import pg from 'pg';
import { loadPipelineConfig, type PipelineConfig, type SourceConfig } from './config.js';
import { acquire, lastGood, markGood, type FetchContext } from './fetch.js';
import { parseSource, type Parsed } from './sources/parse.js';
import { overpassQuery } from './sources/overpass.js';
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
  fillAreasFromTracts,
  scoreLayers,
} from './transforms.js';
import { buildMeta, metricCatalogue, type SourceStatus } from './meta.js';
import { buildTiles } from './build/tiles.js';
import { writeAreaPages } from './build/pages.js';
import { approve, discard, liveVersion, nextVersionId, prune } from './versions.js';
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
  configOverride?: (cfg: PipelineConfig) => PipelineConfig;
}

export interface BuildResult {
  status: 'staged' | 'live' | 'no_change' | 'failed';
  version: string | null;
  sources: SourceStatus[];
  alerts: string[];
  tiles?: Record<string, string>;
  pages?: number;
  contentHash?: string;
  error?: string;
}

const ROLE_ORDER = ['boundary', 'census', 'incidents', 'pois', 'parks', 'osm', 'overlays', 'coverage', 'zones', 'grid'];

/**
 * StatCan census profile API: one request per batch of characteristics, for every tract in Canada (the API has no
 * geography filter that works on CT prefixes), written as one CSV. `live` is the dataflow base URL.
 */
function statcanFetcher(source: SourceConfig, base: string, ctx: FetchContext) {
  return async (dest: string): Promise<string> => {
    // Characteristic ids are the numbers in each spec, after dropping a share's trailing "* 100" multiplier.
    const ids = [...new Set(Object.values(source.census_keys ?? {}).flatMap((spec) => spec.replace(/\*\s*100\s*$/, '').match(/\d+/g) ?? []))].sort((a, b) => Number(a) - Number(b));
    const parts: string[] = [];
    for (let i = 0; i < ids.length; i += 8) {
      const url = `${base.replace(/\/$/, '')}/A5..1.${ids.slice(i, i + 8).join('+')}.1`;
      const res = await (ctx.fetchImpl ?? fetch)(url, {
        // Node's fetch sends accept-language: *, which this API rejects with HTTP 500; ask for English.
        headers: { accept: 'application/vnd.sdmx.data+csv;version=1.0.0', 'accept-language': 'en', 'user-agent': `GTA-Atlas-pipeline/1.0${ctx.contactEmail ? ` (${ctx.contactEmail})` : ''}` },
        signal: AbortSignal.timeout(Math.max(ctx.timeoutMs, 180_000)),
      });
      if (!res.ok) throw new Error(`StatCan API HTTP ${res.status}`);
      const text = await res.text();
      parts.push(parts.length === 0 ? text.trimEnd() : text.slice(text.indexOf('\n') + 1).trimEnd());
    }
    await writeFile(dest, parts.join('\n') + '\n');
    return base;
  };
}

async function acquireAndParse(source: SourceConfig, cfg: PipelineConfig, ctx: FetchContext): Promise<{ parsed: Parsed | null; status: SourceStatus }> {
  const maxChange = source.max_change ?? cfg.sourceDefaults.max_change;
  const fetchLive =
    ctx.mode === 'live' && source.format === 'statcan_sdmx' && source.live
      ? statcanFetcher(source, source.live, ctx)
      : ctx.mode === 'live' && source.live === 'overpass'
      ? async (dest: string) => {
          // OVERPASS_URL may list several endpoints (comma-separated); public mirrors are tried in order.
          const endpoints = (process.env.OVERPASS_URL ?? 'https://overpass-api.de/api/interpreter,https://maps.mail.ru/osm/tools/overpass/api/interpreter').split(',').map((e) => e.trim()).filter(Boolean);
          const errors: string[] = [];
          for (const endpoint of endpoints) {
            try {
              const res = await (ctx.fetchImpl ?? fetch)(endpoint, {
                method: 'POST',
                headers: { 'content-type': 'application/x-www-form-urlencoded', 'user-agent': 'GTA-Atlas-pipeline/1.0' },
                body: `data=${encodeURIComponent(overpassQuery())}`,
                signal: AbortSignal.timeout(600_000),
              });
              if (!res.ok) throw new Error(`HTTP ${res.status}`);
              await writeFile(dest, new Uint8Array(await res.arrayBuffer()));
              return endpoint;
            } catch (err) {
              errors.push(`${new URL(endpoint).host}: ${(err as Error).message}`);
            }
          }
          throw new Error(`Overpass failed (${errors.join('; ')})`);
        }
      : undefined;
  const got = await acquire(source, ctx, fetchLive);
  const base: SourceStatus = { id: source.id, status: 'missing', last_refreshed: null, checksum: null, url: got.url, rows: 0, error: got.error };
  if (!got.file) return { parsed: null, status: base };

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
      if (prev?.meta.rows && Math.abs(parsed.rows - prev.meta.rows) / prev.meta.rows > maxChange && got.dir !== prev.dir) {
        throw new Error(`row count changed from ${prev.meta.rows} to ${parsed.rows} (more than ${Math.round(maxChange * 100)}%)`);
      }
      if (got.dir) await markGood(got.dir, parsed.rows);
    }
    return {
      parsed,
      status: { ...base, status: got.status === 'fallback' ? 'stale' : 'ok', last_refreshed: got.fetchedAt, checksum: got.checksum, rows: parsed.rows },
    };
  } catch (err) {
    const message = (err as Error).message;
    if (ctx.mode === 'fixtures') throw new Error(`${source.id}: ${message}`, { cause: err });
    const prev = await lastGood(ctx.rawDir, source.id);
    if (prev && prev.file !== got.file) {
      const parsed = await tryParse(prev.file);
      return { parsed, status: { ...base, status: 'stale', last_refreshed: prev.meta.fetched_at, checksum: prev.meta.checksum, rows: parsed.rows, error: message } };
    }
    return { parsed: null, status: { ...base, status: 'missing', error: message } };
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
  };
  const sources = cfg.sources.filter((s) => s.enabled).sort((a, b) => ROLE_ORDER.indexOf(a.role) - ROLE_ORDER.indexOf(b.role));
  const statuses: SourceStatus[] = [];
  const parsedBySource = new Map<string, Parsed>();
  const alerts: string[] = [];

  for (const s of sources) {
    log.info('source', { id: s.id });
    const { parsed, status } = await acquireAndParse(s, cfg, ctx);
    statuses.push(status);
    if (parsed) parsedBySource.set(s.id, parsed);
    // A discovered file names its school year (…2024_25…): use it as the period shown next to the numbers.
    if (s.period && opts.mode === 'live' && status.url) {
      const m = /(20\d\d)[_-](\d\d)(?!\d)/.exec(status.url.split('/').pop() ?? '');
      if (m) s.period = `${m[1]}-20${m[2]}`;
    }
    if (status.status === 'stale') alerts.push(`${s.id}: refresh failed (${status.error}); using the last good data from ${status.last_refreshed?.slice(0, 10)}`);
    if (status.status === 'missing' && opts.mode === 'live' && (s.live || status.error)) alerts.push(`${s.id}: no data available${status.error ? ` (${status.error})` : ''}`);
  }
  const boundaries = ['tor_nbhd', 'mis_area'].filter((id) => !parsedBySource.has(id));
  if (boundaries.length) {
    const error = `required boundary source(s) missing: ${boundaries.join(', ')}`;
    await mailer.send({ subject: 'GTA Atlas pipeline failed', text: error });
    return { status: 'failed', version: null, sources: statuses, alerts: [...alerts, error], error };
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
    // Layers whose source is stale are marked so the legend can say "Last updated {date}" (E-09).
    const staleSources = statuses.filter((s) => s.status === 'stale').map((s) => s.id);
    if (staleSources.length) {
      await db.query(`UPDATE area_metrics SET status = 'stale' WHERE version = $1 AND status = 'ok' AND source_id = ANY($2::text[])`, [version, staleSources]);
    }
    const scores = await scoreLayers(db, version, cfg);
    const meta = await buildMeta(db, version, cfg, scores, statuses, builtAt);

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
      return { status: 'no_change', version: live.version, sources: statuses, alerts, contentHash: hash };
    }
    const report = { mode: opts.mode, sources: statuses, alerts, tiles, pages, areas: ids.length };
    await db.query(`UPDATE data_versions SET content_hash = $2, meta = $3, report = $4, census_years = $5 WHERE version = $1`, [version, hash, meta, report, meta.census_years]);
    await writeFile(path.join(dir, 'meta.json'), JSON.stringify(meta));

    let status: BuildResult['status'] = 'staged';
    if (opts.autoApprove) {
      await approve(pool, opts.dataDir, version);
      status = 'live';
    }
    await prune(db, opts.dataDir, opts.keepVersions ?? 5);
    const summary = `Version ${version} ${status}. ${ids.length} areas, ${pages} area pages.\n\nSources:\n${statuses.map((s) => `- ${s.id}: ${s.status}${s.rows ? ` (${s.rows} rows)` : ''}${s.error ? ` — ${s.error}` : ''}`).join('\n')}${alerts.length ? `\n\nAlerts:\n${alerts.map((a) => `- ${a}`).join('\n')}` : ''}`;
    await mailer.send({ subject: `GTA Atlas data ${version}: ${status}${alerts.length ? ` with ${alerts.length} alert(s)` : ''}`, text: summary });
    return { status, version, sources: statuses, alerts, tiles, pages, contentHash: hash };
  } catch (err) {
    const error = (err as Error).message;
    log.error('build failed', { error, version });
    if (version) await discard(db, opts.dataDir, version).catch(() => undefined);
    await mailer.send({ subject: 'GTA Atlas pipeline failed', text: `${error}\n\nThe live version was not changed.` }).catch(() => undefined);
    return { status: 'failed', version: null, sources: statuses, alerts: [...alerts, error], error };
  } finally {
    db.release();
    await pool.end();
  }
}
