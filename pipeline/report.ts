/**
 * Fetch report: after each live build, one Markdown file (and a JSON twin) saying, for every source that failed or
 * needed retries, what failed, every try with its real cause, what kind of failure it was and what to do about it.
 * Written to raw/_reports/ (never under the served data folder): it names hosts and errors, which are not for users.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { AttemptRecord, FailureKind } from './retry.js';

export interface FetchReportEntry {
  id: string;
  name: string;
  status: 'ok' | 'stale' | 'missing';
  rows: number;
  error?: string;
  last_refreshed: string | null;
  has_live_url: boolean;
  attempts: AttemptRecord[];
  failureKind?: FailureKind;
  stage: 'download' | 'validate' | null;
}

const ADVICE: Record<FailureKind | 'validation', { what: string; fix: string }> = {
  http_server: {
    what: "The publisher's server returned an error (5xx). It is usually overloaded or briefly down.",
    fix: 'Usually passes on its own: the next run retries. If it fails several runs in a row, open the URL in a browser and check the publisher for an outage or a new address.',
  },
  http_rate_limited: {
    what: 'The server asked us to slow down (429 or 503).',
    fix: 'Raise PIPELINE_RETRY_BASE_MS (or PIPELINE_OVERPASS_RETRY_BASE_MS for OpenStreetMap), or run this source at a quieter hour with --only.',
  },
  http_client: {
    what: 'The server rejected the request (4xx). The file most likely moved or the API changed. This is not retried.',
    fix: 'Find the new download link on the dataset page and update `live:` for this source in config/sources.yaml.',
  },
  timeout: {
    what: 'No complete answer arrived before the timeout.',
    fix: 'If the server is just slow, raise PIPELINE_FETCH_TIMEOUT_MS. A machine that went to sleep during the run also shows up as a timeout.',
  },
  network: {
    what: 'The connection failed before any answer: name lookup, refused or reset connection, or a certificate problem.',
    fix: 'Check the machine can reach the host (`curl -I <url>` from the server). A wrong host name in config/sources.yaml or a firewall also shows up here.',
  },
  connection_cut: {
    what: 'The download started, then the connection dropped part way through.',
    fix: 'Usually a network blip or the machine sleeping mid-download; the retries normally cover it. If it repeats, the file may be too big for the timeout: raise PIPELINE_FETCH_TIMEOUT_MS.',
  },
  other: {
    what: 'The download worked but its content could not be used.',
    fix: 'Read the error: the file format or columns may have changed. Compare a fresh download with the parser for this source.',
  },
  validation: {
    what: 'The file downloaded but failed the checks (too few rows, a big change from the last run, or a parse error).',
    fix: 'Open the downloaded file under raw/<source>/ and compare it with the last good one. If the change is real, adjust min_rows or max_change for this source in config/sources.yaml.',
  },
};

function kindOf(e: FetchReportEntry): FailureKind | 'validation' {
  return e.stage === 'validate' ? 'validation' : (e.failureKind ?? 'other');
}

const fmtMs = (ms: number) => (ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`);
const cell = (s: string) => s.replace(/\|/g, '\\|').replace(/\n/g, ' ');

function attemptsTable(attempts: AttemptRecord[]): string[] {
  if (attempts.length === 0) return ['No download was tried.'];
  return [
    '| Request | Try | Started (UTC) | Took | Result |',
    '|---|---|---|---|---|',
    ...attempts.map((a) => `| ${cell(a.label)} | ${a.attempt} | ${a.at.slice(0, 19).replace('T', ' ')} | ${fmtMs(a.ms)} | ${a.ok ? 'ok' : `${a.kind}: ${cell(a.error ?? '')}`} |`),
  ];
}

export function renderFetchReport(entries: FetchReportEntry[], builtAt: string): string {
  const failed = entries.filter((e) => e.error);
  const recovered = entries.filter((e) => !e.error && e.attempts.some((a) => !a.ok));
  const noUrl = entries.filter((e) => !e.error && !e.has_live_url && e.status === 'missing');
  const ok = entries.filter((e) => !e.error && e.status !== 'missing');
  const out: string[] = [
    `# Fetch report, ${builtAt.slice(0, 19).replace('T', ' ')} UTC`,
    '',
    `${ok.length} sources loaded, ${failed.length} failed, ${recovered.length} needed retries, ${noUrl.length} have no download link.`,
    '',
  ];
  if (failed.length) {
    out.push('## Failed', '');
    for (const e of failed) {
      const advice = ADVICE[kindOf(e)];
      out.push(
        `### ${e.id}: ${e.name}`,
        '',
        `- **Result:** ${e.status === 'stale' ? `kept the last good data from ${e.last_refreshed?.slice(0, 10) ?? 'an earlier run'}` : 'no data (never loaded before), shown as "Not available"'}`,
        `- **Kind:** ${kindOf(e)} (failed at the ${e.stage ?? 'download'} step)`,
        `- **Error:** ${e.error}`,
        `- **What it means:** ${advice.what}`,
        `- **What to do:** ${advice.fix}`,
        '',
        ...attemptsTable(e.attempts),
        '',
      );
    }
  }
  if (recovered.length) {
    out.push('## Loaded after retries', '', 'These worked in the end; repeated entries here across runs point at an unreliable source.', '');
    for (const e of recovered) out.push(`### ${e.id}: ${e.name}`, '', ...attemptsTable(e.attempts), '');
  }
  if (noUrl.length) {
    out.push('## No download link', '', 'Not a failure: these have no `live:` URL yet. Drop a file in raw/<source>/manual/ or add a URL (docs/auto/BLOCKERS.md).', '');
    out.push(...noUrl.map((e) => `- ${e.id}: ${e.name}`), '');
  }
  if (!failed.length && !recovered.length) out.push('Every download worked on the first try.', '');
  return out.join('\n');
}

/** Writes raw/_reports/<stamp>.md and .json, plus latest.md and latest.json. Returns the .md path. */
export async function writeFetchReport(rawDir: string, entries: FetchReportEntry[], builtAt: string): Promise<string> {
  const dir = path.join(rawDir, '_reports');
  await mkdir(dir, { recursive: true });
  const stamp = builtAt.replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
  const md = renderFetchReport(entries, builtAt);
  const json = JSON.stringify({ built_at: builtAt, sources: entries }, null, 2);
  const file = path.join(dir, `fetch-${stamp}.md`);
  await Promise.all([
    writeFile(file, md),
    writeFile(path.join(dir, `fetch-${stamp}.json`), json),
    writeFile(path.join(dir, 'latest.md'), md),
    writeFile(path.join(dir, 'latest.json'), json),
  ]);
  return file;
}
