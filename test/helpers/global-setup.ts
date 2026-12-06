/**
 * Runs once before the suite: migrates the test database and builds one live data version from the fixtures, so
 * API tests run against the same data the pipeline produces (no mocks). Pipeline tests use their own database.
 */
import path from 'node:path';
import { rm } from 'node:fs/promises';
import pg from 'pg';
import { migrate } from '../../src/db/migrate.js';
import { runBuild } from '../../pipeline/build.js';
import { silentLogger } from '../../pipeline/util.js';
import { createMailer } from '../../src/lib/mailer.js';

export const TEST_DATA_DIR = path.resolve('.harness/test-data/api');

export async function ensureDatabase(url: string): Promise<void> {
  const u = new URL(url);
  const name = u.pathname.slice(1);
  u.pathname = '/app';
  const admin = new pg.Client({ connectionString: u.toString() });
  await admin.connect();
  try {
    const r = await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [name]);
    if (r.rowCount === 0) await admin.query(`CREATE DATABASE "${name.replace(/"/g, '')}"`);
  } finally {
    await admin.end();
  }
}

export async function resetData(url: string): Promise<void> {
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  try {
    await c.query('TRUNCATE data_versions, reports, geocode_cache, sources RESTART IDENTITY CASCADE');
  } finally {
    await c.end();
  }
}

export default async function setup(): Promise<void> {
  const url = process.env.TEST_DATABASE_URL ?? `postgres://app:app@localhost:${process.env.DB_DEV_PORT ?? '55432'}/app_test`;
  await ensureDatabase(url);
  await migrate(url);
  await resetData(url);
  await rm(TEST_DATA_DIR, { recursive: true, force: true });
  const res = await runBuild({
    databaseUrl: url,
    mode: 'fixtures',
    repoDir: path.resolve('.'),
    configDir: path.resolve('config'),
    dataDir: TEST_DATA_DIR,
    rawDir: path.resolve('.harness/test-data/raw'),
    autoApprove: true,
    stamp: '20261206',
    builtAt: '2026-12-06T03:00:00.000Z',
    log: silentLogger,
    mailer: createMailer({ MAILER: 'memory', SMTP_URL: '', ALERT_EMAIL_TO: '', ALERT_EMAIL_FROM: '' }),
  });
  if (res.status !== 'live') throw new Error(`fixture build failed: ${res.error ?? res.status}`);
}
