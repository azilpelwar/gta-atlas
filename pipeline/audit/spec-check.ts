/**
 * Spec check: compares what the specs promise (config/layers.yaml, web/src/lib/sections.ts, config/census.yaml,
 * narrowed by config/spec-check.yaml) with what a built data version actually holds. Run after a live build:
 *
 *   DATABASE_URL=... npx tsx pipeline/audit/spec-check.ts [--version vYYYYMMDD-N] [--out docs/audit/SPEC-CHECK-REPORT.md]
 *
 * Without --version it checks the live version. Exit code 1 when any promised value is missing (a gap), so it can
 * gate a release. The report lists every gap with the source behind it. See docs/SPEC-CHECK.md.
 */
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import pg from 'pg';
import { parse } from 'yaml';
import { loadPipelineConfig } from '../config.js';
import { CITIES, CITY_LABEL, MAIN_UNITS, type City } from '../../src/lib/cities.js';

export interface AcceptedGap {
  /** Metric, breakdown or overlay/point type id, as in the report's Item column. */
  key: string;
  /** City ids, or `all` for overlays and points. */
  cities: string[];
  /** The decision or blocker that accepts the gap: D-nnn (docs/DECISIONS.md), B-n (docs/auto/BLOCKERS.md), AC-nn. */
  ref: string;
  why: string;
}

export interface Expectations {
  min_coverage: number;
  accepted?: AcceptedGap[];
  scope: Record<string, { cities: string[]; why: string }>;
  overlays: Record<string, { min: number; why: string }>;
  points: Record<string, { min: number; why: string }>;
}

export interface Gap {
  kind: string;
  item: string;
  /** Metric, breakdown or overlay/point type id (what `accepted` entries match). */
  key: string;
  /** City id, or `all`. */
  cityId: string;
  city: string;
  found: string;
  sources: string;
}

const arg = (name: string): string | undefined => {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
};

/** Metric and breakdown ids per panel section, read from the web app so the check follows what users see. */
async function panelItems(repo: string): Promise<{ metrics: string[]; breakdowns: string[] }> {
  const text = await readFile(path.join(repo, 'web/src/lib/sections.ts'), 'utf8');
  const ids = (key: string) => [...text.matchAll(new RegExp(`${key}: \\[([^\\]]*)\\]`, 'g'))].flatMap((m) => [...m[1]!.matchAll(/'([a-z0-9_]+)'/g)].map((x) => x[1]!));
  return { metrics: [...new Set(ids('metrics'))], breakdowns: [...new Set(ids('breakdowns'))] };
}

const pct = (n: number, d: number) => (d === 0 ? '—' : `${Math.round((n / d) * 100)}%`);

export async function loadExpectations(repo: string): Promise<Expectations> {
  return parse(await readFile(path.join(repo, 'config/spec-check.yaml'), 'utf8')) as Expectations;
}

export async function specCheck(db: pg.ClientBase, repo: string, version?: string, expectations?: Expectations): Promise<{ markdown: string; gaps: Gap[]; version: string }> {
  const cfg = await loadPipelineConfig(path.join(repo, 'config'));
  const exp = expectations ?? (await loadExpectations(repo));
  const v =
    version ??
    (await db.query<{ version: string }>(`SELECT version FROM data_versions WHERE status = 'live'`)).rows[0]?.version;
  if (!v) throw new Error('no live data version; pass --version');
  const report = (await db.query<{ report: { sources?: { id: string; status: string; rows: number; url: string }[]; mode?: string } }>(`SELECT report FROM data_versions WHERE version = $1`, [v])).rows[0]?.report ?? {};
  const statusOf = new Map((report.sources ?? []).map((s) => [s.id, s]));
  const srcState = (ids: string[]) =>
    ids
      .map((id) => {
        const s = statusOf.get(id);
        const conf = cfg.sources.find((x) => x.id === id);
        const state = !conf ? 'not in config' : !conf.live ? 'no live URL' : (s?.status ?? 'not run');
        return `${id} (${state})`;
      })
      .join(', ');

  // Main areas per city, and how many have each metric / breakdown.
  const totals = new Map<string, number>();
  for (const r of (await db.query<{ city: string; n: number }>(`SELECT city, count(*)::int AS n FROM areas WHERE version = $1 AND unit = ANY($2) AND coalesce(population, 0) > 0 GROUP BY city`, [v, [...MAIN_UNITS]])).rows) totals.set(r.city, r.n);
  const have = new Map<string, number>();
  const sourcesOf = new Map<string, Set<string>>();
  for (const r of (
    await db.query<{ metric_id: string; city: string; n: number; srcs: string[] }>(
      `SELECT m.metric_id, a.city, count(*) FILTER (WHERE m.value IS NOT NULL)::int AS n, array_agg(DISTINCT m.source_id) AS srcs
         FROM area_metrics m JOIN areas a ON a.version = m.version AND a.id = m.area_id
        WHERE m.version = $1 AND a.unit = ANY($2) AND coalesce(a.population, 0) > 0 GROUP BY 1, 2`,
      [v, [...MAIN_UNITS]],
    )
  ).rows) {
    have.set(`${r.metric_id}|${r.city}`, r.n);
    sourcesOf.set(r.metric_id, new Set([...(sourcesOf.get(r.metric_id) ?? []), ...r.srcs]));
  }
  for (const r of (
    await db.query<{ breakdown_id: string; city: string; n: number; srcs: string[] }>(
      `SELECT b.breakdown_id, a.city, count(*) FILTER (WHERE b.status IN ('ok', 'low_confidence') AND jsonb_array_length(b.items) > 0)::int AS n, array_agg(DISTINCT b.source_id) AS srcs
         FROM area_breakdowns b JOIN areas a ON a.version = b.version AND a.id = b.area_id
        WHERE b.version = $1 AND a.unit = ANY($2) AND coalesce(a.population, 0) > 0 GROUP BY 1, 2`,
      [v, [...MAIN_UNITS]],
    )
  ).rows) {
    have.set(`breakdown:${r.breakdown_id}|${r.city}`, r.n);
    sourcesOf.set(`breakdown:${r.breakdown_id}`, new Set([...(sourcesOf.get(`breakdown:${r.breakdown_id}`) ?? []), ...r.srcs]));
  }

  const gaps: Gap[] = [];
  const rows: string[] = [];
  const check = (kind: string, item: string, key: string, cities: readonly string[], srcIds: string[]) => {
    const id = key.replace(/^breakdown:/, '');
    const cells = CITIES.map((c) => {
      const total = totals.get(c) ?? 0;
      const n = have.get(`${key}|${c}`) ?? 0;
      if (!cities.includes(c)) return n > 0 ? `${pct(n, total)} (extra)` : 'n/a';
      const ok = total > 0 && n / total >= exp.min_coverage;
      if (!ok) gaps.push({ kind, item, key: id, cityId: c, city: CITY_LABEL[c as City], found: `${n} of ${total} areas`, sources: srcState(srcIds) });
      return `${ok ? '✅' : '❌'} ${pct(n, total)}`;
    });
    rows.push(`| ${kind} | ${item} | ${cells.join(' | ')} |`);
  };

  // 1. Dock and panel layers: every city whose units list is non-empty.
  for (const l of cfg.layers.layers) {
    const cities = CITIES.filter((c) => (l.units[c] ?? []).length > 0 && (l.units[c] ?? []).some((u) => (MAIN_UNITS as readonly string[]).includes(u)));
    check(`layer ${l.kind}`, `${l.id} ${l.name} (${l.metric})`, l.metric, cities, l.sources);
  }
  // 2. Panel metrics and People panel breakdowns.
  const panel = await panelItems(repo);
  const layerMetrics = new Set(cfg.layers.layers.map((l) => l.metric));
  for (const m of panel.metrics.filter((x) => !layerMetrics.has(x))) {
    const cities = exp.scope[m]?.cities ?? CITIES;
    check('panel metric', m, m, cities, [...(sourcesOf.get(m) ?? [])]);
  }
  for (const b of panel.breakdowns) {
    const cities = exp.scope[b]?.cities ?? CITIES;
    check('breakdown', b, `breakdown:${b}`, cities, [...(sourcesOf.get(`breakdown:${b}`) ?? [])]);
  }

  // 3. Overlays and points.
  const counted = async (table: 'overlays' | 'pois', type: string) =>
    (await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM ${table} WHERE version = $1 AND type = $2`, [v, type])).rows[0]?.n ?? 0;
  const thingRows: string[] = [];
  for (const [kind, table, spec] of [['overlay', 'overlays', exp.overlays], ['points', 'pois', exp.points]] as const) {
    for (const [type, e] of Object.entries(spec)) {
      const n = await counted(table, type);
      const srcs = [...new Set([...cfg.layers.overlays.filter((o) => o.types.includes(type)).flatMap((o) => o.sources), ...cfg.sources.filter((s) => s.poi_type === type).map((s) => s.id)])];
      const ok = n >= e.min;
      if (!ok) gaps.push({ kind, item: type, key: type, cityId: 'all', city: 'all', found: `${n} rows (min ${e.min})`, sources: srcState(srcs) });
      thingRows.push(`| ${kind} | ${type} | ${ok ? '✅' : '❌'} ${n} | ${e.why} |`);
    }
  }

  // 4. Sources: configured without a live URL, or failed / fell back in this build.
  const sourceRows = cfg.sources.map((s) => {
    const st = statusOf.get(s.id);
    const state = !s.live ? (st?.status === 'ok' ? 'manual file' : 'NO LIVE URL') : (st?.status ?? 'not run');
    return `| ${s.id} | ${s.name} | ${state} | ${st?.rows ?? 0} |`;
  });

  const lines = [
    `# Spec check — ${v}`,
    '',
    `Generated by \`npm run spec-check\` (docs/SPEC-CHECK.md). Build mode: ${report.mode ?? 'unknown'}. A value counts when`,
    `at least ${Math.round(exp.min_coverage * 100)}% of a city's populated main areas have it (employment
lands with no residents are left out). Scope limits come from config/spec-check.yaml.`,
    '',
    `**${gaps.length} gap(s).**`,
    '',
    '## Gaps',
    '',
    gaps.length ? '| What | Item | City | Found | Sources (state) |\n|---|---|---|---|---|' : 'None.',
    ...gaps.map((g) => `| ${g.kind} | ${g.item} | ${g.city} | ${g.found} | ${g.sources} |`),
    '',
    '## Coverage by city (share of populated main areas with a value)',
    '',
    `| What | Item | ${CITIES.map((c) => CITY_LABEL[c]).join(' | ')} |`,
    `|---|---|${CITIES.map(() => '---').join('|')}|`,
    ...rows,
    '',
    '## Overlays and points',
    '',
    '| What | Type | Rows | Spec |',
    '|---|---|---|---|',
    ...thingRows,
    '',
    '## Sources in this build',
    '',
    '| Id | Name | State | Rows |',
    '|---|---|---|---|',
    ...sourceRows,
    '',
  ];
  return { markdown: lines.join('\n'), gaps, version: v };
}

async function main() {
  const repo = path.resolve('.');
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL ?? 'postgres://app:app@127.0.0.1:55432/app' });
  const client = await pool.connect();
  try {
    const { markdown, gaps } = await specCheck(client, repo, arg('--version'));
    const out = arg('--out');
    if (out) {
      await mkdir(path.dirname(out), { recursive: true });
      await writeFile(out, markdown);
    }
    process.stdout.write(out ? `spec check: ${gaps.length} gap(s), report in ${out}\n` : markdown);
    process.exitCode = gaps.length > 0 ? 1 : 0;
  } finally {
    client.release();
    await pool.end();
  }
}

if (import.meta.url === `file://${process.argv[1]}`) void main();
