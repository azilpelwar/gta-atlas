/**
 * Build quality gates (D-161). Run on every build after the metrics are computed, so a future download can't
 * silently bring back what was fixed by hand once:
 * - raw names: an area shown to people whose name is a bare census code ("Census tract 5350527.10", "0577.12");
 * - coverage regressions: a city that had a metric for most of its areas in the live version and lost it now
 *   (a source that changed shape, a broken join, a missing geocode).
 * Either one holds the version for review: it is staged but never auto-approved, and the alert email names why.
 */
import type pg from 'pg';

type Q = pg.ClientBase;

/** Bare codes: "Census tract 5350527.10", "tract 0577.12", "5350527.10", "0577.12", "Area 12". */
export const RAW_NAME = /^\s*((census\s+)?tract\s*)?\d{3,}(\.\d{2})?\s*$|^\s*(census\s+tract|area|zone)\s+\d+(\.\d+)?\s*$|\d{7}\.\d{2}/i;

export function isRawName(name: string): boolean {
  return RAW_NAME.test(name);
}

export interface NameIssue {
  id: string;
  name: string;
}

/** Areas people see (main units and census tracts) whose name is a raw code. */
export async function rawNameIssues(db: Q, v: string): Promise<NameIssue[]> {
  const res = await db.query<{ id: string; name: string }>(
    `SELECT id, name FROM areas WHERE version = $1 AND unit IN ('tor_nbhd', 'mis_area', 'ct_area', 'ct') ORDER BY id`,
    [v],
  );
  return res.rows.filter((r) => isRawName(r.name));
}

export interface CoverageRow {
  city: string;
  metric_id: string;
  areas: number;
  with_value: number;
}

export interface CoverageRegression {
  city: string;
  metric: string;
  before: number; // share 0–1 in the live version
  after: number; // share 0–1 in this build
}

/** Share of each city's main areas with a usable value, per metric. */
export async function coverage(db: Q, v: string): Promise<CoverageRow[]> {
  const res = await db.query<CoverageRow>(
    `SELECT a.city, m.metric_id, count(*)::int AS areas,
            count(*) FILTER (WHERE m.status IN ('ok', 'low_confidence', 'stale'))::int AS with_value
       FROM area_metrics m JOIN areas a ON a.version = m.version AND a.id = m.area_id
      WHERE m.version = $1 AND a.unit IN ('tor_nbhd', 'mis_area', 'ct_area')
      GROUP BY a.city, m.metric_id`,
    [v],
  );
  return res.rows;
}

/**
 * Metrics a city had for at least `minBefore` of its areas in the live version and that dropped by more than
 * `maxDrop` (share points) in this build. A metric that disappeared entirely counts as a drop to 0.
 */
export function findRegressions(before: CoverageRow[], after: CoverageRow[], maxDrop = 0.1, minBefore = 0.5): CoverageRegression[] {
  const share = (r: CoverageRow) => (r.areas > 0 ? r.with_value / r.areas : 0);
  const now = new Map(after.map((r) => [`${r.city}|${r.metric_id}`, share(r)]));
  const out: CoverageRegression[] = [];
  for (const r of before) {
    const b = share(r);
    if (b < minBefore) continue;
    const a = now.get(`${r.city}|${r.metric_id}`) ?? 0;
    if (b - a > maxDrop) out.push({ city: r.city, metric: r.metric_id, before: Math.round(b * 1000) / 1000, after: Math.round(a * 1000) / 1000 });
  }
  return out.sort((x, y) => x.city.localeCompare(y.city) || x.metric.localeCompare(y.metric));
}

export interface QualityReport {
  raw_names: NameIssue[];
  coverage_regressions: CoverageRegression[];
  /** True when the version must be reviewed before it goes live. */
  hold: boolean;
  alerts: string[];
}

export async function checkQuality(db: Q, v: string, liveVersion: string | null, opts: { maxDrop?: number } = {}): Promise<QualityReport> {
  const raw = await rawNameIssues(db, v);
  const regressions = liveVersion ? findRegressions(await coverage(db, liveVersion), await coverage(db, v), opts.maxDrop ?? 0.1) : [];
  const alerts: string[] = [];
  if (raw.length) {
    const sample = raw.slice(0, 5).map((r) => `${r.id} "${r.name}"`).join(', ');
    alerts.push(`quality: ${raw.length} area(s) still have a raw census code as their name (${sample}${raw.length > 5 ? ', ...' : ''}); check the naming sources (bram_spa, dur_comm, dur_muni, tor_districts, osm places)`);
  }
  for (const r of regressions) {
    alerts.push(`quality: ${r.city} ${r.metric} coverage fell from ${Math.round(r.before * 100)}% to ${Math.round(r.after * 100)}% of areas since the live version`);
  }
  return { raw_names: raw, coverage_regressions: regressions, hold: raw.length > 0 || regressions.length > 0, alerts };
}
