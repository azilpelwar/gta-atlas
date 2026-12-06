/**
 * The live data version and its meta. Meta only changes when a version goes live, so it is cached per version id:
 * every request still reads the live version id from Postgres (one indexed row), so a switch is seen at once and
 * nothing goes stale across restarts or instances.
 */
import type { Queryable } from '../../db/pool.js';
import { AppError } from '../../lib/errors.js';
import type { MetricCatalogue } from '../areas/record.js';

export interface LiveMeta {
  version: string;
  meta: Record<string, unknown> & { catalogue?: MetricCatalogue; coverage_box?: CoverageBox };
  json: string;
  etag: string;
}

export interface CoverageBox {
  min_lat: number;
  max_lat: number;
  min_lng: number;
  max_lng: number;
}

let cached: LiveMeta | null = null;

export async function getLive(db: Queryable): Promise<LiveMeta> {
  const live = await db.query<{ version: string; content_hash: string }>(
    `SELECT version, content_hash FROM data_versions WHERE status = 'live'`,
  );
  const row = live.rows[0];
  if (!row) throw new AppError('NO_LIVE_DATA', 'No data version is live yet. Try again in a few minutes.');
  if (cached && cached.version === row.version && cached.etag === `"${row.content_hash.slice(0, 32)}"`) return cached;
  const res = await db.query<{ meta: LiveMeta['meta'] }>(`SELECT meta FROM data_versions WHERE version = $1`, [row.version]);
  const meta = res.rows[0]?.meta ?? {};
  const { catalogue: _catalogue, ...publicMeta } = meta;
  cached = { version: row.version, meta, json: JSON.stringify(publicMeta), etag: `"${row.content_hash.slice(0, 32)}"` };
  return cached;
}

export function catalogueOf(live: LiveMeta): MetricCatalogue {
  return live.meta.catalogue ?? {};
}

export const DEFAULT_COVERAGE: CoverageBox = { min_lat: 43.4, max_lat: 44.1, min_lng: -80.1, max_lng: -78.9 };
