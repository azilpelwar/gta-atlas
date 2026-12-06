/**
 * Pipeline end to end on the bundled fixtures, in its own database (app_pipeline_test): golden values, idempotent
 * rebuilds, stale fallback for a failed source, failed builds that leave the live version alone, approve/rollback,
 * and the tile contract (no L13, hidden values never coloured as data).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import path from 'node:path';
import { cp, mkdir, readFile, rm, writeFile, readlink } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import pg from 'pg';
import { PMTiles, type Source, type RangeResponse } from 'pmtiles';
import { VectorTile } from '@mapbox/vector-tile';
import { PbfReader } from 'pbf';
import { migrate } from '../../src/db/migrate.js';
import { runBuild, type BuildOptions } from '../../pipeline/build.js';
import { approve, rollback } from '../../pipeline/versions.js';
import { silentLogger } from '../../pipeline/util.js';
import { createMailer } from '../../src/lib/mailer.js';
import { ensureDatabase, resetData } from '../helpers/global-setup.js';

const URL_ = (process.env.DATABASE_URL ?? '').replace(/\/app_test$/, '/app_pipeline_test');
const ROOT = path.resolve('.harness/test-data/pipeline');
const DATA = path.join(ROOT, 'data');
const RAW = path.join(ROOT, 'raw');
let pool: pg.Pool;

const base = (over: Partial<BuildOptions> = {}): BuildOptions => ({
  databaseUrl: URL_, mode: 'fixtures', repoDir: path.resolve('.'), configDir: path.resolve('config'), dataDir: DATA, rawDir: RAW,
  autoApprove: true, stamp: '20261206', builtAt: '2026-12-06T03:00:00.000Z', log: silentLogger,
  mailer: createMailer({ MAILER: 'memory', SMTP_URL: '', ALERT_EMAIL_TO: '', ALERT_EMAIL_FROM: '' }), ...over,
});

class FileSource implements Source {
  constructor(private buf: Buffer) {}
  getKey() { return 'f'; }
  async getBytes(offset: number, length: number): Promise<RangeResponse> {
    const b = this.buf.subarray(offset, offset + length);
    return { data: b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer };
  }
}

beforeAll(async () => {
  await ensureDatabase(URL_);
  await migrate(URL_);
  await resetData(URL_);
  await rm(ROOT, { recursive: true, force: true });
  pool = new pg.Pool({ connectionString: URL_, max: 2 });
});
afterAll(async () => {
  await pool.end();
});

describe('fixture build', () => {
  let first: Awaited<ReturnType<typeof runBuild>>;
  beforeAll(async () => {
    first = await runBuild(base());
  });

  it('builds and approves a version', async () => {
    expect(first.status).toBe('live');
    expect(first.version).toBe('v20261206');
    expect(await readlink(path.join(DATA, 'live'))).toBe('v20261206');
    const counts = (await pool.query(`SELECT unit, count(*)::int AS n FROM areas WHERE version = 'v20261206' GROUP BY unit ORDER BY unit`)).rows;
    expect(counts).toEqual([{ unit: 'ct', n: 44 }, { unit: 'mis_area', n: 10 }, { unit: 'peel_div', n: 2 }, { unit: 'tor_nbhd', n: 12 }]);
  });

  it('matches the golden values for key metrics', async () => {
    const golden = JSON.parse(await readFile(path.resolve('test/pipeline/golden/fixture-metrics.json'), 'utf8')) as Record<string, unknown>;
    const rows = (await pool.query(
      `SELECT area_id || '|' || metric_id AS k, value, pct_city, class, status FROM area_metrics
        WHERE version = 'v20261206' AND area_id IN ('tor_nbhd_070', 'tor_nbhd_168', 'mis_area_meadowvale', 'ct_5350004.00', 'peel_div_11')
        ORDER BY 1`,
    )).rows;
    const actual = Object.fromEntries(rows.map((r) => [r.k, { value: r.value, pct_city: r.pct_city, class: r.class, status: r.status }]));
    if (process.env.UPDATE_GOLDEN === '1') {
      await writeFile(path.resolve('test/pipeline/golden/fixture-metrics.json'), JSON.stringify(actual, null, 1) + '\n');
    }
    expect(actual).toEqual(golden);
  });

  it('names census tracts by their area with a qualifier, never by a raw code, and keeps the number apart (D-158)', async () => {
    const rows = (await pool.query<{ id: string; name: string; tract: string | null; parent: string }>(
      `SELECT c.id, c.name, c.tract, p.name AS parent FROM areas c JOIN areas p ON p.version = c.version AND p.id = c.parent_id
        WHERE c.version = 'v20261206' AND c.unit = 'ct' ORDER BY c.id`,
    )).rows;
    expect(rows.length).toBe(44);
    for (const r of rows) {
      expect(r.name).not.toMatch(/\d{3}/);
      expect(r.name.startsWith(r.parent)).toBe(true);
      expect(r.tract).toMatch(/^\d{4}\.\d{2}$|^\d{7}\.\d{2}$/);
    }
    // Tracts sharing a parent are told apart by direction from the group's centre.
    const names = rows.map((r) => r.name);
    expect(new Set(names).size).toBe(names.length);
    expect(names.some((n) => /\((central|(inner |outer )?(north|south|east|west|north-east|north-west|south-east|south-west))\)$/.test(n))).toBe(true);
  });

  it('labels Toronto neighbourhoods and their tracts with their former municipality (D-158)', async () => {
    const d = (await pool.query<{ district: string | null; n: number }>(
      `SELECT district, count(*)::int AS n FROM areas WHERE version = 'v20261206' AND city = 'toronto' AND unit IN ('tor_nbhd', 'ct') GROUP BY district ORDER BY district`,
    )).rows;
    expect(d.map((r) => r.district)).toEqual(['Etobicoke', 'Old Toronto']);
    const mis = (await pool.query(`SELECT count(*)::int AS n FROM areas WHERE version = 'v20261206' AND city = 'mississauga' AND district IS NOT NULL`)).rows[0];
    expect(mis.n).toBe(0);
  });

  it('counts Mississauga child care from the provincial file and keeps spaces Toronto-only (D-159)', async () => {
    const r = (await pool.query<{ metric_id: string; source_id: string; status: string }>(
      `SELECT metric_id, source_id, status FROM area_metrics WHERE version = 'v20261206' AND area_id = 'mis_area_meadowvale'
          AND metric_id IN ('childcare_count_1km', 'childcare_spaces_per_100') ORDER BY metric_id`,
    )).rows;
    expect(r[0]).toMatchObject({ metric_id: 'childcare_count_1km', source_id: 'on_childcare', status: 'ok' });
    const t = (await pool.query(`SELECT source_id FROM area_metrics WHERE version = 'v20261206' AND area_id = 'tor_nbhd_070' AND metric_id = 'childcare_count_1km'`)).rows[0];
    expect(t.source_id).toBe('ont_childcare');
  });

  it('records the quality gates in the build report and passes them on fixtures (D-161)', async () => {
    const rep = (await pool.query<{ report: { quality: { raw_names: unknown[]; coverage_regressions: unknown[]; hold: boolean } } }>(
      `SELECT report FROM data_versions WHERE version = 'v20261206'`,
    )).rows[0]!.report;
    expect(rep.quality).toMatchObject({ raw_names: [], coverage_regressions: [], hold: false });
  });

  it('never stores a hidden value as a number (E-07)', async () => {
    const r = await pool.query(`SELECT count(*)::int AS n FROM area_metrics WHERE status IN ('suppressed','not_available') AND value IS NOT NULL`);
    expect(r.rows[0].n).toBe(0);
  });

  it('writes area JSON, pages, sitemap and robots.txt', async () => {
    const rec = JSON.parse(await readFile(path.join(DATA, 'v20261206', 'areas', 'tor_nbhd_070.json'), 'utf8'));
    expect(rec.name).toBe('South Riverdale');
    const page = await readFile(path.join(DATA, 'v20261206', 'pages', 'toronto', 'south-riverdale', 'index.html'), 'utf8');
    expect(page).toContain('<h1');
    expect(page).toContain('South Riverdale');
    expect(await readFile(path.join(DATA, 'v20261206', 'sitemap.xml'), 'utf8')).toContain('/toronto/south-riverdale');
    expect(await readFile(path.join(DATA, 'v20261206', 'robots.txt'), 'utf8')).toContain('Sitemap:');
  });

  it('writes tiles with class properties, no L13, and hidden values marked as no data', async () => {
    const pm = new PMTiles(new FileSource(await readFile(path.join(DATA, 'v20261206', 'areas.pmtiles'))));
    const header = await pm.getHeader();
    expect(header.minZoom).toBe(8);
    const z = 12;
    const n = 2 ** z;
    const x = Math.floor(((-79.325 + 180) / 360) * n);
    const latRad = (43.70 * Math.PI) / 180;
    const y = Math.floor(((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n);
    const t = await pm.getZxy(z, x, y);
    expect(t).toBeDefined();
    const raw = new Uint8Array(t!.data);
    const bytes = raw[0] === 0x1f && raw[1] === 0x8b ? gunzipSync(raw) : raw;
    const vt = new VectorTile(new PbfReader(bytes));
    expect(Object.keys(vt.layers)).toContain('tor_nbhd');
    const layer = vt.layers.tor_nbhd!;
    const props = Array.from({ length: layer.length }, (_, i) => layer.feature(i).properties);
    const sr = props.find((p) => p.name === 'South Riverdale')!;
    expect(sr).toBeDefined();
    expect(sr).toHaveProperty('c_l03');
    expect(Object.keys(sr).some((k) => k.endsWith('l13'))).toBe(false);
    for (const p of props) for (const [k, v] of Object.entries(p)) if (k.startsWith('c_')) expect(Number(v)).toBeLessThanOrEqual(6);
  });

  it('writes a zoomed-out district layer ranked across the GTA, with GTA-wide breaks in meta (D-176)', async () => {
    const pm = new PMTiles(new FileSource(await readFile(path.join(DATA, 'v20261206', 'areas.pmtiles'))));
    const z = 9;
    const n = 2 ** z;
    const x = Math.floor(((-79.4 + 180) / 360) * n);
    const latRad = (43.68 * Math.PI) / 180;
    const y = Math.floor(((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n);
    const props: Record<string, unknown>[] = [];
    for (const dx of [-1, 0]) {
      const t = await pm.getZxy(z, x + dx, y);
      if (!t) continue;
      const raw = new Uint8Array(t.data);
      const vt = new VectorTile(new PbfReader(raw[0] === 0x1f && raw[1] === 0x8b ? gunzipSync(raw) : raw));
      const layer = vt.layers.district;
      if (layer) for (let i = 0; i < layer.length; i++) props.push(layer.feature(i).properties);
    }
    expect(props.length).toBeGreaterThan(0);
    expect(props.some((p) => p.city === 'toronto')).toBe(true);
    expect(props.some((p) => p.name === 'Mississauga')).toBe(true);
    for (const p of props) {
      expect(p.unit).toBe('district');
      expect(String(p.id)).toMatch(/^district_[a-z]+_[a-z0-9-]+$/);
      expect(Number(p.c_l08)).toBeLessThanOrEqual(6);
    }
    // Districts are tile-only: never an area, so no panel, page or search entry.
    expect((await pool.query(`SELECT count(*)::int AS n FROM areas WHERE id LIKE 'district_%'`)).rows[0].n).toBe(0);
    const meta = (await pool.query(`SELECT meta FROM data_versions WHERE version = 'v20261206'`)).rows[0].meta;
    const income = meta.layers.find((l: { id: string }) => l.id === 'l08');
    expect(income.district_classes).toHaveLength(6);
    expect(meta.zoom.district_until).toBe(10);
  });

  it('a rebuild with unchanged inputs is discarded as no_change (idempotent)', async () => {
    const again = await runBuild(base());
    expect(again.status).toBe('no_change');
    expect(again.version).toBe('v20261206');
    const versions = (await pool.query(`SELECT version FROM data_versions ORDER BY version`)).rows.map((r) => r.version);
    expect(versions).toEqual(['v20261206']);
  });
});

describe('failures and fallbacks', () => {
  it('keeps the live version when a required boundary source is missing, and sends an alert', async () => {
    const mailer = createMailer({ MAILER: 'memory', SMTP_URL: '', ALERT_EMAIL_TO: '', ALERT_EMAIL_FROM: '' });
    const res = await runBuild(base({ mailer, configOverride: (c) => ({ ...c, sources: c.sources.map((s) => (s.id === 'tor_nbhd' ? { ...s, fixture: null } : s)) }) }));
    expect(res.status).toBe('failed');
    expect(mailer.sent[0]!.subject).toContain('failed');
    const live = (await pool.query(`SELECT version FROM data_versions WHERE status = 'live'`)).rows;
    expect(live).toEqual([{ version: 'v20261206' }]);
  });

  it('falls back to the last good file when a live download fails, and marks the source stale (E-09)', async () => {
    // Live mode: every source comes from a manual drop-in copy of its fixture, except tps_mci which has a URL that fails.
    const cfgDir = path.resolve('config');
    const { loadPipelineConfig } = await import('../../pipeline/config.js');
    const cfg = await loadPipelineConfig(cfgDir);
    for (const s of cfg.sources) {
      if (!s.fixture) continue;
      const dir = s.id === 'tps_mci' ? path.join(RAW, s.id, '20261201') : path.join(RAW, s.id, 'manual');
      await mkdir(dir, { recursive: true });
      const file = path.basename(s.fixture);
      await cp(path.resolve(s.fixture), path.join(dir, file));
      if (s.id === 'tps_mci') {
        await writeFile(path.join(dir, 'meta.json'), JSON.stringify({ url: 'https://example.invalid/mci.csv', fetched_at: '2026-12-01T00:00:00.000Z', checksum: 'x', file, bytes: 1, rows: 0 }));
        await writeFile(path.join(dir, '.ok'), '');
      }
    }
    const failing = (async () => { throw new Error('connection reset'); }) as unknown as typeof fetch;
    const res = await runBuild(base({
      mode: 'live', stamp: '20261207', fetchImpl: failing, timeoutMs: 1000, autoApprove: false,
      // Fixture extracts are far below the real min_rows, so the row floor is lifted here.
      configOverride: (c) => ({ ...c, sources: c.sources.map((s) => ({ ...s, min_rows: 0, live: s.id === 'tps_mci' ? 'https://example.invalid/mci.csv' : null })) }),
    }));
    expect(res.error ?? res.status).toBe('staged');
    const mci = res.sources.find((s) => s.id === 'tps_mci')!;
    expect(mci.status).toBe('stale');
    expect(res.alerts.some((a) => a.startsWith('tps_mci'))).toBe(true);
    const stale = await pool.query(`SELECT count(*)::int AS n FROM area_metrics WHERE version = $1 AND metric_id = 'crime_rate' AND status = 'stale'`, [res.version]);
    expect(stale.rows[0].n).toBeGreaterThan(0);
  }, 60_000);

  it('marks metrics from a source that failed to load as not_available, never as 0 (D-127)', async () => {
    // Same live drop-ins as above, minus the City of Toronto childcare file: the source is missing and has no last
    // good copy. Toronto's counts come only from that file; other cities count from Ontario's file (D-159).
    await rm(path.join(RAW, 'ont_childcare'), { recursive: true, force: true });
    const failing = (async () => { throw new Error('connection reset'); }) as unknown as typeof fetch;
    const res = await runBuild(base({
      mode: 'live', stamp: '20261208', fetchImpl: failing, timeoutMs: 1000, autoApprove: false,
      configOverride: (c) => ({ ...c, sources: c.sources.map((s) => ({ ...s, min_rows: 0, live: null })) }),
    }));
    expect(res.error ?? res.status).toBe('staged');
    expect(res.sources.find((s) => s.id === 'ont_childcare')!.status).toBe('missing');
    const r = await pool.query(
      `SELECT count(*) FILTER (WHERE status <> 'not_available' OR value IS NOT NULL)::int AS shown, count(*)::int AS n
         FROM area_metrics WHERE version = $1 AND metric_id = 'childcare_count_1km' AND source_id = 'ont_childcare'`, [res.version]);
    expect(r.rows[0].n).toBeGreaterThan(0);
    expect(r.rows[0].shown).toBe(0);
    const kept = await pool.query(`SELECT count(*)::int AS n FROM area_metrics WHERE version = $1 AND metric_id = 'eqao_avg' AND value IS NOT NULL`, [res.version]);
    expect(kept.rows[0].n).toBeGreaterThan(0);
  }, 60_000);

  it('approves a staged version and rolls back to the previous one', async () => {
    const staged = (await pool.query(`SELECT version FROM data_versions WHERE status = 'staged' ORDER BY version DESC LIMIT 1`)).rows[0].version as string;
    // This version came from a live-mode build, so approve runs the publication gate; the fixtures cover two cities
    // only, so this test accepts every gap the gate finds (the gate itself is tested below).
    const { publicationGate } = await import('../../pipeline/audit/gate.js');
    const { loadExpectations } = await import('../../pipeline/audit/spec-check.js');
    const exp = await loadExpectations(path.resolve('.'));
    const c = await pool.connect();
    const found = await publicationGate(c, path.resolve('.'), staged, exp).finally(() => c.release());
    const acceptAll = { ...exp, accepted: [...(exp.accepted ?? []), ...found.blocking.map((g) => ({ key: g.key, cities: [g.cityId], ref: 'B-7', why: 'fixtures' }))] };
    await approve(pool, DATA, staged, { repoDir: path.resolve('.'), expectations: acceptAll });
    expect((await pool.query(`SELECT version FROM data_versions WHERE status = 'live'`)).rows[0].version).toBe(staged);
    expect(await readlink(path.join(DATA, 'live'))).toBe(staged);
    const back = await rollback(pool, DATA);
    expect(back).toBe('v20261206');
    expect(await readlink(path.join(DATA, 'live'))).toBe('v20261206');
    const live = (await pool.query(`SELECT count(*)::int AS n FROM data_versions WHERE status = 'live'`)).rows[0].n;
    expect(live).toBe(1);
  });

  it('refuses two live versions at the database level', async () => {
    await expect(pool.query(`UPDATE data_versions SET status = 'live'`)).rejects.toThrow();
  });
});

describe('publication gate (D-172)', () => {
  const liveNow = async () => (await pool.query(`SELECT version FROM data_versions WHERE status = 'live'`)).rows[0].version as string;

  it('blocks a manual approve of a live-mode version with unaccepted gaps, then approves it once they are accepted', async () => {
    const before = await liveNow();
    const cand = (await pool.query(`SELECT version FROM data_versions WHERE status <> 'live' ORDER BY version DESC LIMIT 1`)).rows[0].version as string;
    await pool.query(`UPDATE data_versions SET report = report || '{"mode":"live"}'::jsonb WHERE version = $1`, [cand]);
    const { PublicationBlocked } = await import('../../pipeline/audit/gate.js');
    const { loadExpectations } = await import('../../pipeline/audit/spec-check.js');
    const exp = await loadExpectations(path.resolve('.'));

    // The fixtures have no Brampton or Durham areas: every promise for those cities is an unaccepted gap.
    const err = await approve(pool, DATA, cand, { repoDir: path.resolve('.'), expectations: exp }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(PublicationBlocked);
    const blocked = (err as InstanceType<typeof PublicationBlocked>).result;
    expect(blocked.blocking.some((g) => g.cityId === 'brampton')).toBe(true);
    expect(await liveNow()).toBe(before);
    expect(await readlink(path.join(DATA, 'live'))).toBe(before);
    const gate = (await pool.query(`SELECT report->'gate' AS g FROM data_versions WHERE version = $1`, [cand])).rows[0].g;
    expect(gate.ok).toBe(false);
    expect(await readFile(path.join(DATA, cand, 'spec-check.md'), 'utf8')).toContain('BLOCKED');

    // Accepted by a recorded blocker: the same version now goes live, and the gate record names the reference.
    const accepted = [...(exp.accepted ?? []), ...blocked.blocking.map((g) => ({ key: g.key, cities: [g.cityId], ref: 'B-7', why: 'test' }))];
    await approve(pool, DATA, cand, { repoDir: path.resolve('.'), expectations: { ...exp, accepted } });
    expect(await liveNow()).toBe(cand);
    const ok = (await pool.query(`SELECT report->'gate' AS g FROM data_versions WHERE version = $1`, [cand])).rows[0].g;
    expect(ok.ok).toBe(true);
    expect(ok.accepted.some((a: { ref: string }) => a.ref === 'B-7')).toBe(true);
    // Rollback restores the last good version without a new check.
    await rollback(pool, DATA);
    expect(await liveNow()).toBe(before);
  });

  it('ignores an accepted entry without a decision or blocker reference', async () => {
    const { publicationGate } = await import('../../pipeline/audit/gate.js');
    const { loadExpectations } = await import('../../pipeline/audit/spec-check.js');
    const exp = await loadExpectations(path.resolve('.'));
    const c = await pool.connect();
    try {
      const first = await publicationGate(c, path.resolve('.'), await liveNow(), exp);
      const g = first.blocking[0]!;
      const res = await publicationGate(c, path.resolve('.'), await liveNow(), { ...exp, accepted: [...(exp.accepted ?? []), { key: g.key, cities: [g.cityId], ref: 'because', why: 'x' }] });
      expect(res.blocking.length).toBe(first.blocking.length);
    } finally {
      c.release();
    }
  });

  it('keeps the last good version live when an automatic publication is blocked', async () => {
    const before = await liveNow();
    const res = await runBuild(base({
      stamp: '20261208', forceGate: true,
      configOverride: (cfg) => ({ ...cfg, layers: { ...cfg.layers, layers: cfg.layers.layers.map((l, i) => (i === 0 ? { ...l, caveat: `${l.caveat} (gate test)` } : l)) } }),
    }));
    expect(res.status).toBe('blocked');
    expect(res.alerts.some((a) => a.includes('publication of') && a.includes('blocked'))).toBe(true);
    expect(await liveNow()).toBe(before);
    expect((await pool.query(`SELECT status FROM data_versions WHERE version = $1`, [res.version])).rows[0].status).toBe('staged');
  }, 120_000);

  it('accepts every gap of the last live build (docs/audit/SPEC-CHECK-REPORT.md) by a recorded reference', async () => {
    const { REF_PATTERN } = await import('../../pipeline/audit/gate.js');
    const { loadExpectations } = await import('../../pipeline/audit/spec-check.js');
    const exp = await loadExpectations(path.resolve('.'));
    const docs = (await Promise.all(['docs/DECISIONS.md', 'docs/auto/BLOCKERS.md', 'SPEC.md'].map((f) => readFile(path.resolve(f), 'utf8')))).join('\n');
    for (const a of exp.accepted ?? []) {
      expect(a.ref).toMatch(REF_PATTERN);
      expect(docs).toContain(a.ref);
    }
    const report = await readFile(path.resolve('docs/audit/SPEC-CHECK-REPORT.md'), 'utf8');
    const ids: Record<string, string> = { Toronto: 'toronto', Mississauga: 'mississauga', Brampton: 'brampton', 'Durham Region': 'durham', all: 'all' };
    const gaps = [...report.split('## Coverage')[0]!.matchAll(/^\| (?:layer dock|layer panel|panel metric|overlay|points|breakdown) \| (.+?) \| (.+?) \|/gm)]
      .map((m) => ({ key: /\((\w+)\)/.exec(m[1]!)?.[1] ?? m[1]!, city: ids[m[2]!]! }));
    expect(gaps.length).toBeGreaterThan(0);
    for (const g of gaps) expect(exp.accepted?.some((a) => a.key === g.key && a.cities.includes(g.city)), `${g.key} ${g.city}`).toBe(true);
  });
});

describe('unknown population', () => {
  it('does not call an area with no census count "few residents" (only a known small count is)', async () => {
    const { loadPipelineConfig } = await import('../../pipeline/config.js');
    const { markLowConfidence } = await import('../../pipeline/transforms.js');
    const { metricCatalogue } = await import('../../pipeline/meta.js');
    const { loadAreaRecords } = await import('../../src/modules/areas/record.js');
    const cfg = await loadPipelineConfig(path.resolve('config'));
    const v = 'v20261206';
    const row = (await pool.query(
      `SELECT a.id, a.population, m.metric_id FROM areas a JOIN area_metrics m ON m.area_id = a.id AND m.version = a.version
        WHERE a.version = $1 AND a.unit = 'ct' AND m.status = 'ok' AND m.metric_id <> 'population' LIMIT 1`, [v])).rows[0] as { id: string; population: number; metric_id: string };
    const statusOf = async () => (await pool.query(`SELECT status FROM area_metrics WHERE version = $1 AND area_id = $2 AND metric_id = $3`, [v, row.id, row.metric_id])).rows[0].status as string;
    const reasonOf = async () => (await loadAreaRecords(pool, v, [row.id], metricCatalogue(cfg)))[0]!.low_confidence_reason;
    const client = await pool.connect();
    try {
      await pool.query(`UPDATE areas SET population = NULL WHERE version = $1 AND id = $2`, [v, row.id]);
      await markLowConfidence(client, v, cfg);
      expect(await statusOf()).toBe('ok');
      expect(await reasonOf()).toBeNull();

      await pool.query(`UPDATE areas SET population = 100 WHERE version = $1 AND id = $2`, [v, row.id]);
      await markLowConfidence(client, v, cfg);
      expect(await statusOf()).toBe('low_confidence');
      expect(await reasonOf()).toContain('Few residents');
    } finally {
      await pool.query(`UPDATE areas SET population = $3 WHERE version = $1 AND id = $2`, [v, row.id, row.population]);
      await pool.query(`UPDATE area_metrics SET status = 'ok' WHERE version = $1 AND area_id = $2 AND metric_id = $3`, [v, row.id, row.metric_id]);
      client.release();
    }
  });
});
