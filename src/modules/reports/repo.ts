import type { Queryable } from '../../db/pool.js';

export interface ReportRow { id: string; area_id: string; metric: string | null; comment: string; email: string | null; created_at: Date }

export async function areaExists(db: Queryable, version: string, id: string): Promise<boolean> {
  const r = await db.query(`SELECT 1 FROM areas WHERE version = $1 AND id = $2`, [version, id]);
  return (r.rowCount ?? 0) > 0;
}

export async function insertReport(db: Queryable, r: { area_id: string; metric: string | null; comment: string; email: string | null }) {
  const res = await db.query<{ id: string; created_at: Date }>(
    `INSERT INTO reports (area_id, metric, comment, email) VALUES ($1, $2, $3, $4) RETURNING id, created_at`,
    [r.area_id, r.metric, r.comment, r.email],
  );
  return res.rows[0]!;
}

/** Reports not yet sent in a digest, oldest first. */
export async function newReports(db: Queryable, limit = 500): Promise<ReportRow[]> {
  const res = await db.query<ReportRow>(
    `SELECT id, area_id, metric, comment, email, created_at FROM reports WHERE status = 'new' ORDER BY created_at, id LIMIT $1`, [limit]);
  return res.rows;
}

export async function markDigested(db: Queryable, ids: string[]): Promise<void> {
  if (ids.length) await db.query(`UPDATE reports SET status = 'digested' WHERE id = ANY($1::uuid[]) AND status = 'new'`, [ids]);
}

/** Retention (SPEC.md §11): reports older than the retention window are deleted. */
export async function deleteOldReports(db: Queryable, days: number): Promise<number> {
  const res = await db.query(`DELETE FROM reports WHERE created_at < now() - make_interval(days => $1)`, [days]);
  return res.rowCount ?? 0;
}
