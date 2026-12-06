/** Publish stage (SPEC.md §10.7): staged → live, rollback, pruning, and the `live` symlink nginx serves. */
import { readdir, rename, rm, symlink, stat, unlink } from 'node:fs/promises';
import path from 'node:path';
import type pg from 'pg';
import { publicationGate, recordGate, PublicationBlocked } from './audit/gate.js';
import type { Expectations } from './audit/spec-check.js';

export interface ApproveOptions {
  /** Repository root holding config/ and web/src/lib/sections.ts (what the spec check compares against). */
  repoDir?: string;
  /** Rollback only: the version was approved before, so it is restored without a new check. */
  skipGate?: boolean;
  /** Tests: expectations to use instead of config/spec-check.yaml. */
  expectations?: Expectations;
  /** Tests: gate a fixture-mode version too. */
  forceGate?: boolean;
}

export async function nextVersionId(db: pg.ClientBase, stamp: string): Promise<string> {
  const r = await db.query<{ version: string }>(`SELECT version FROM data_versions WHERE version = $1 OR version LIKE $2`, [`v${stamp}`, `v${stamp}-%`]);
  if (r.rowCount === 0) return `v${stamp}`;
  // Always past the highest suffix, never into a gap: tile URLs carry the version and are cached as immutable,
  // so a pruned version id must never be reused.
  const max = Math.max(1, ...r.rows.map((x) => Number(/-(\d+)$/.exec(x.version)?.[1] ?? 1)));
  return `v${stamp}-${max + 1}`;
}

export async function liveVersion(db: pg.ClientBase): Promise<{ version: string; content_hash: string } | null> {
  const r = await db.query<{ version: string; content_hash: string }>(`SELECT version, content_hash FROM data_versions WHERE status = 'live'`);
  return r.rows[0] ?? null;
}

async function pointLive(dataDir: string, version: string): Promise<void> {
  // Atomic swap: create a temp symlink, then rename over `live`.
  const tmp = path.join(dataDir, `.live-${process.pid}-${Date.now()}`);
  await symlink(version, tmp);
  await rename(tmp, path.join(dataDir, 'live'));
}

/**
 * Makes `version` live (from staged or retired). The previous live version is retired. A version built from live
 * sources passes the publication gate first (D-172): a gap without an accepted decision or blocker throws
 * PublicationBlocked and nothing changes.
 */
export async function approve(db: pg.Pool, dataDir: string, version: string, opts: ApproveOptions = {}): Promise<void> {
  if (!opts.skipGate) {
    const c = await db.connect();
    try {
      const mode = (await c.query<{ mode: string | null }>(`SELECT report->>'mode' AS mode FROM data_versions WHERE version = $1`, [version])).rows[0]?.mode;
      if (mode === 'live' || opts.forceGate) {
        const result = await publicationGate(c, opts.repoDir ?? process.cwd(), version, opts.expectations);
        await recordGate(c, dataDir, result);
        if (!result.ok) throw new PublicationBlocked(result);
      }
    } finally {
      c.release();
    }
  }
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const r = await client.query<{ status: string }>(`SELECT status FROM data_versions WHERE version = $1 FOR UPDATE`, [version]);
    if (!r.rows[0]) throw new Error(`version ${version} not found`);
    try {
      await stat(path.join(dataDir, version));
    } catch {
      throw new Error(`files for ${version} are missing in ${dataDir}`);
    }
    await client.query(`UPDATE data_versions SET status = 'retired' WHERE status = 'live' AND version <> $1`, [version]);
    await client.query(`UPDATE data_versions SET status = 'live', approved_at = now() WHERE version = $1`, [version]);
    await pointLive(dataDir, version);
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}

/** Rollback = make the most recent retired version live again. */
export async function rollback(db: pg.Pool, dataDir: string): Promise<string> {
  const r = await db.query<{ version: string }>(`SELECT version FROM data_versions WHERE status = 'retired' ORDER BY approved_at DESC NULLS LAST, version DESC LIMIT 1`);
  const prev = r.rows[0]?.version;
  if (!prev) throw new Error('no earlier version to roll back to');
  await approve(db, dataDir, prev, { skipGate: true });
  return prev;
}

/** Keeps the live version plus the newest `keep - 1` others (DB rows and folders). */
export async function prune(db: pg.ClientBase, dataDir: string, keep: number): Promise<string[]> {
  const r = await db.query<{ version: string; status: string }>(`SELECT version, status FROM data_versions ORDER BY built_at DESC, version DESC`);
  const keepSet = new Set<string>();
  for (const row of r.rows) if (row.status === 'live') keepSet.add(row.version);
  for (const row of r.rows) if (keepSet.size < keep) keepSet.add(row.version);
  const removed = r.rows.filter((row) => !keepSet.has(row.version)).map((row) => row.version);
  for (const v of removed) {
    await db.query(`DELETE FROM data_versions WHERE version = $1 AND status <> 'live'`, [v]);
  }
  try {
    for (const d of await readdir(dataDir)) {
      if (/^v\d{8}(-\d+)?$/.test(d) && !keepSet.has(d)) await rm(path.join(dataDir, d), { recursive: true, force: true });
    }
  } catch {
    /* data dir may not exist yet */
  }
  return removed;
}

export async function discard(db: pg.ClientBase, dataDir: string, version: string): Promise<void> {
  await db.query(`DELETE FROM data_versions WHERE version = $1 AND status <> 'live'`, [version]);
  await rm(path.join(dataDir, version), { recursive: true, force: true });
}

export async function removeLiveLink(dataDir: string): Promise<void> {
  await unlink(path.join(dataDir, 'live')).catch(() => undefined);
}
