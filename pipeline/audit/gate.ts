/**
 * Publication gate (docs/SPEC-CHECK.md §3, D-172): before a live-mode version replaces the live one, run the spec
 * check against that exact version. Every gap must be accepted in config/spec-check.yaml `accepted:` by a decision or
 * blocker id; any other gap blocks the publication and the last good version stays live. Fixture builds skip the gate
 * (they cover two cities on purpose), and rollback skips it (it restores a version that was already approved).
 */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type pg from 'pg';
import { specCheck, loadExpectations, type AcceptedGap, type Expectations, type Gap } from './spec-check.js';

export const REF_PATTERN = /^(D-\d{3}|B-\d+|AC2?-\d+|P2-\d+)$/;

export interface GateResult {
  version: string;
  ok: boolean;
  blocking: Gap[];
  accepted: (Gap & { ref: string })[];
  markdown: string;
}

export class PublicationBlocked extends Error {
  constructor(readonly result: GateResult) {
    super(
      `publication of ${result.version} blocked: ${result.blocking.length} spec gap(s) without an accepted decision or blocker:\n` +
        result.blocking.map((g) => `- ${g.kind} ${g.item} — ${g.city}: ${g.found}`).join('\n') +
        '\nThe live version was not changed. Fix the data, or accept the gap in config/spec-check.yaml with a D-/B- reference.',
    );
  }
}

function acceptance(g: Gap, accepted: AcceptedGap[]): AcceptedGap | undefined {
  return accepted.find((a) => a.key === g.key && (a.cities.includes(g.cityId) || a.cities.includes('*')) && REF_PATTERN.test(a.ref));
}

/** Runs the spec check on `version` and splits its gaps into accepted and blocking. */
export async function publicationGate(db: pg.ClientBase, repo: string, version: string, expectations?: Expectations): Promise<GateResult> {
  const exp = expectations ?? (await loadExpectations(repo));
  const { markdown, gaps } = await specCheck(db, repo, version, exp);
  const accepted: GateResult['accepted'] = [];
  const blocking: Gap[] = [];
  for (const g of gaps) {
    const a = acceptance(g, exp.accepted ?? []);
    if (a) accepted.push({ ...g, ref: a.ref });
    else blocking.push(g);
  }
  const verdict = [
    `## Publication gate`,
    '',
    blocking.length
      ? `**BLOCKED: ${blocking.length} gap(s) have no accepted decision or blocker.** The live version stays.`
      : `**APPROVED: every gap is accepted by a recorded decision or blocker.**`,
    '',
    '| Gap | City | Found | Accepted by |',
    '|---|---|---|---|',
    ...gaps.map((g) => `| ${g.kind} ${g.item} | ${g.city} | ${g.found} | ${acceptance(g, exp.accepted ?? [])?.ref ?? '**none (blocks)**'} |`),
    '',
  ].join('\n');
  return { version, ok: blocking.length === 0, blocking, accepted, markdown: `${markdown}\n${verdict}` };
}

/** Writes the gate report next to the version's files and records the verdict in data_versions.report.gate. */
export async function recordGate(db: pg.ClientBase, dataDir: string, result: GateResult): Promise<void> {
  const dir = path.join(dataDir, result.version);
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, 'spec-check.md'), result.markdown);
  const gate = {
    ok: result.ok,
    checked_at: new Date().toISOString(),
    blocking: result.blocking.map((g) => ({ key: g.key, city: g.cityId, found: g.found })),
    accepted: result.accepted.map((g) => ({ key: g.key, city: g.cityId, ref: g.ref })),
  };
  await db.query(`UPDATE data_versions SET report = coalesce(report, '{}'::jsonb) || jsonb_build_object('gate', $2::jsonb) WHERE version = $1`, [result.version, JSON.stringify(gate)]);
}
