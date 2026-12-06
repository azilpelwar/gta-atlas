/**
 * First start (docs/DECISIONS.md D-115): when no data version is live, build one from the bundled fixtures (or the
 * live sources, if PIPELINE_MODE=live) and approve it, so `docker compose up` alone gives a working map.
 * Runs in the background; until it finishes the API answers 503 NO_LIVE_DATA.
 */
import path from 'node:path';
import type { FastifyBaseLogger } from 'fastify';
import { config } from './config.js';
import { pool } from './db/pool.js';
import { createMailer } from './lib/mailer.js';
import { runBuild } from '../pipeline/build.js';

export async function seedIfEmpty(log: FastifyBaseLogger): Promise<void> {
  const live = await pool.query(`SELECT 1 FROM data_versions WHERE status = 'live'`);
  if ((live.rowCount ?? 0) > 0) return;
  log.info({ mode: config.PIPELINE_MODE }, 'no live data version: building the first one');
  const res = await runBuild({
    databaseUrl: config.DATABASE_URL, mode: config.PIPELINE_MODE, repoDir: path.resolve('.'), configDir: path.resolve(config.CONFIG_DIR),
    dataDir: path.resolve(config.DATA_DIR), rawDir: path.resolve(config.RAW_DIR), contactEmail: config.PIPELINE_CONTACT_EMAIL,
    autoApprove: true, keepVersions: config.KEEP_VERSIONS, mailer: createMailer(config),
    log: { info: (msg, data) => log.info(data ?? {}, msg), warn: (msg, data) => log.warn(data ?? {}, msg), error: (msg, data) => log.error(data ?? {}, msg) },
  });
  log.info({ status: res.status, version: res.version }, 'seed build finished');
}
