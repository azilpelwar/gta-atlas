import type { Queryable } from '../../db/pool.js';
import { AppError } from '../../lib/errors.js';
import type { Mailer } from '../../lib/mailer.js';
import { getLive } from '../meta/live.js';
import { areaExists, deleteOldReports, insertReport, markDigested, newReports } from './repo.js';
import type { ReportBody } from './schema.js';

export async function createReport(db: Queryable, body: ReportBody) {
  if (body.website && body.website.trim() !== '') throw new AppError('REJECTED', 'Report rejected');
  const live = await getLive(db);
  if (!(await areaExists(db, live.version, body.area_id))) throw new AppError('NOT_FOUND', 'Area not found');
  const row = await insertReport(db, { area_id: body.area_id, metric: body.metric ?? null, comment: body.comment, email: body.email ?? null });
  return { id: row.id, status: 'received' as const, created_at: row.created_at.toISOString() };
}

/** Daily digest to the owner (FR-20). Sends nothing when there are no new reports. */
export async function sendDigest(db: Queryable, mailer: Mailer, retentionDays: number, includeEmails: boolean) {
  const deleted = await deleteOldReports(db, retentionDays);
  const rows = await newReports(db);
  if (rows.length === 0) return { sent: 0, deleted };
  const lines = rows.map((r) => `- ${r.created_at.toISOString()} ${r.area_id}${r.metric ? ` / ${r.metric}` : ''}${r.email ? ' (reply-to given)' : ''}\n  ${r.comment.replace(/\s+/g, ' ')}${r.email && includeEmails ? `\n  Reply to: ${r.email}` : ''}`);
  await mailer.send({ subject: `GTA Atlas: ${rows.length} new report${rows.length === 1 ? '' : 's'}`, text: `New problem reports since the last digest:\n\n${lines.join('\n\n')}\n` });
  await markDigested(db, rows.map((r) => r.id));
  return { sent: rows.length, deleted };
}
