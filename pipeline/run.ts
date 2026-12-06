/**
 * Pipeline job entry (SPEC.md §10, §15): `node dist/pipeline/run.js <job> [args]` or `npm run pipeline -- <job>`.
 *   build [--mode fixtures|live] [--only a,b] [--approve]   fetch, validate, transform, stage a new version
 *   approve <version>                                        make a staged version live (live builds pass the spec-check gate first)
 *   check <version>                                          run the publication gate on a version without approving it
 *   rollback                                                 make the previous version live again
 *   versions                                                 list versions
 *   report                                                   print the last live build's fetch report (why sources failed)
 *   digest                                                   email new problem reports to the owner, prune old ones
 *   release-watch                                            check census release dates and alert the owner
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import pg from 'pg';
import { loadConfig } from '../src/config.js';
import { createMailer } from '../src/lib/mailer.js';
import { migrate } from '../src/db/migrate.js';
import { sendDigest } from '../src/modules/reports/service.js';
import { runBuild } from './build.js';
import { approve, rollback } from './versions.js';
import { publicationGate, recordGate } from './audit/gate.js';
import { loadPipelineConfig } from './config.js';
import { consoleLogger } from './util.js';

function flag(args: string[], name: string): string | undefined {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
}

export async function main(argv: string[]): Promise<number> {
  const [job, ...args] = argv;
  const cfg = loadConfig();
  const mailer = createMailer(cfg);
  const repoDir = path.resolve('.');
  await migrate(cfg.DATABASE_URL);
  const pool = new pg.Pool({ connectionString: cfg.DATABASE_URL, max: 2 });
  try {
    switch (job) {
      case 'build': {
        const mode = (flag(args, 'mode') ?? cfg.PIPELINE_MODE) as 'fixtures' | 'live';
        const res = await runBuild({
          databaseUrl: cfg.DATABASE_URL, mode, repoDir, configDir: path.resolve(cfg.CONFIG_DIR), dataDir: path.resolve(cfg.DATA_DIR),
          rawDir: path.resolve(cfg.RAW_DIR), contactEmail: cfg.PIPELINE_CONTACT_EMAIL, timeoutMs: cfg.PIPELINE_FETCH_TIMEOUT_MS,
          autoApprove: args.includes('--approve') || cfg.AUTO_APPROVE, keepVersions: cfg.KEEP_VERSIONS,
          only: flag(args, 'only')?.split(','), mailer, log: consoleLogger,
          retry: { attempts: cfg.PIPELINE_RETRY_ATTEMPTS, baseDelayMs: cfg.PIPELINE_RETRY_BASE_MS },
          overpassRetry: { attempts: cfg.PIPELINE_RETRY_ATTEMPTS, baseDelayMs: cfg.PIPELINE_OVERPASS_RETRY_BASE_MS },
        });
        console.log(JSON.stringify({ status: res.status, version: res.version, alerts: res.alerts, error: res.error, fetch_report: res.fetchReport }, null, 2));
        // blocked = built and staged, but the spec-check gate kept the last good version live (D-172).
        return res.status === 'failed' || res.status === 'blocked' ? 1 : 0;
      }
      case 'approve': {
        const v = args[0];
        if (!v || !/^v\d{8}(-\d+)?$/.test(v)) throw new Error('usage: approve vYYYYMMDD[-n]');
        await approve(pool, path.resolve(cfg.DATA_DIR), v, { repoDir });
        console.log(`${v} is live`);
        return 0;
      }
      case 'check': {
        const v = args[0];
        if (!v || !/^v\d{8}(-\d+)?$/.test(v)) throw new Error('usage: check vYYYYMMDD[-n]');
        const client = await pool.connect();
        try {
          const result = await publicationGate(client, repoDir, v);
          await recordGate(client, path.resolve(cfg.DATA_DIR), result);
          console.log(result.markdown);
          console.log(result.ok ? `${v}: approvable` : `${v}: blocked (${result.blocking.length} gap(s))`);
          return result.ok ? 0 : 1;
        } finally {
          client.release();
        }
      }
      case 'rollback': {
        const v = await rollback(pool, path.resolve(cfg.DATA_DIR));
        console.log(`rolled back: ${v} is live`);
        return 0;
      }
      case 'versions': {
        const r = await pool.query(`SELECT version, status, built_at, approved_at, left(content_hash, 12) AS hash FROM data_versions ORDER BY built_at DESC`);
        console.table(r.rows);
        return 0;
      }
      case 'report': {
        const file = path.join(path.resolve(cfg.RAW_DIR), '_reports', 'latest.md');
        console.log(await readFile(file, 'utf8').catch(() => `No fetch report yet (${file}): run a live build first.`));
        return 0;
      }
      case 'digest': {
        const out = await sendDigest(pool, mailer, cfg.REPORT_RETENTION_DAYS, cfg.MAILER === 'smtp');
        console.log(JSON.stringify(out));
        return 0;
      }
      case 'release-watch': {
        // Census topic release dates come from config/census.yaml; on or after a date, remind the owner (§10.6).
        const pc = await loadPipelineConfig(path.resolve(cfg.CONFIG_DIR));
        const today = new Date().toISOString().slice(0, 10);
        const due = Object.entries(pc.census.topics).filter(([, t]) => t.release_2026 && t.release_2026 <= today);
        if (due.length) {
          await mailer.send({ subject: 'GTA Atlas: census release due', text: `These census topics have a new release due or out:\n${due.map(([k, t]) => `- ${k}: ${t.release_2026}`).join('\n')}\nCheck the release, update config/census.yaml, then run a build.` });
        }
        console.log(JSON.stringify({ due: due.map(([k]) => k) }));
        return 0;
      }
      default:
        console.error('usage: run.ts build|approve|check|rollback|versions|report|digest|release-watch');
        return 2;
    }
  } finally {
    await pool.end();
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (err: unknown) => {
      console.error(err instanceof Error ? err.message : err);
      process.exit(1);
    },
  );
}
