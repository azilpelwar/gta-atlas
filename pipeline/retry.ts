/**
 * Retry with exponential backoff for source downloads, plus the failure details the fetch report needs: every attempt
 * is recorded with its time, duration, the real cause (Node's fetch hides it behind "fetch failed" / "terminated")
 * and a failure kind that says whether waiting can help.
 */
import type { Logger } from './util.js';

/**
 * - http_server: the publisher's server answered 5xx (overloaded or broken); usually passes.
 * - http_rate_limited: 429 or 503 with Retry-After; slow down.
 * - http_client: 4xx; the URL moved or the API changed. Waiting does not help, so it is not retried.
 * - timeout: no complete answer within the timeout.
 * - network: DNS, refused or reset connection before an answer.
 * - connection_cut: the answer started, then the connection dropped mid-download.
 * - other: anything else (bad content, a parser error inside the fetcher).
 */
export type FailureKind = 'http_server' | 'http_rate_limited' | 'http_client' | 'timeout' | 'network' | 'connection_cut' | 'other';

export interface AttemptRecord {
  label: string; // what was being fetched, e.g. "statcan_ct chunk 3/20" or "gtfs_stations ttc"
  attempt: number;
  at: string; // ISO start time
  ms: number; // duration
  ok: boolean;
  error?: string;
  kind?: FailureKind;
}

/** A non-2xx response, carrying the status so the failure can be classified. */
export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'HttpError';
  }
}

/** Throws HttpError unless the response is 2xx. `what` names the request in the message ("StatCan API", "GTFS ttc"). */
export function assertOk(res: Response, what: string): void {
  if (!res.ok) throw new HttpError(res.status, `${what}: HTTP ${res.status}`);
}

function chain(err: unknown): unknown[] {
  const out: unknown[] = [];
  let e: unknown = err;
  for (let i = 0; e && i < 5; i++) {
    out.push(e);
    e = (e as { cause?: unknown }).cause;
  }
  return out;
}

/** The message plus each cause's code and message: "fetch failed ← ECONNRESET: read ECONNRESET". */
export function describeError(err: unknown): string {
  const parts = chain(err).map((e) => {
    if (!(e instanceof Error)) return String(e);
    const code = (e as { code?: unknown }).code;
    return typeof code === 'string' && !e.message.includes(code) ? `${code}: ${e.message}` : e.message;
  });
  // A wrapper's message often already holds its cause's text (RetryError, "GTFS ttc: …"): skip what is said already.
  const out: string[] = [];
  for (const p of parts) if (!out.some((o) => o.includes(p))) out.push(p);
  return out.join(' ← ').slice(0, 500);
}

const NETWORK_CODES = /^(ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ECONNRESET|EHOSTUNREACH|ENETUNREACH|EPIPE|UND_ERR_CONNECT_TIMEOUT|CERT_|UNABLE_TO_|DEPTH_ZERO|SELF_SIGNED)/;

export function classify(err: unknown): FailureKind {
  const errs = chain(err);
  for (const e of errs) {
    if (e instanceof HttpError) {
      if (e.status === 429 || e.status === 503) return 'http_rate_limited';
      if (e.status === 408) return 'timeout';
      return e.status >= 500 ? 'http_server' : 'http_client';
    }
  }
  for (const e of errs) {
    const name = (e as { name?: unknown }).name;
    const code = String((e as { code?: unknown }).code ?? '');
    if (name === 'TimeoutError' || name === 'AbortError' || code === 'UND_ERR_HEADERS_TIMEOUT' || code === 'UND_ERR_BODY_TIMEOUT' || code === 'ETIMEDOUT') return 'timeout';
    if (code === 'UND_ERR_SOCKET' || (e instanceof Error && e.message === 'terminated')) return 'connection_cut';
    if (NETWORK_CODES.test(code)) return 'network';
  }
  if (errs.some((e) => e instanceof Error && e.message === 'fetch failed')) return 'network';
  return 'other';
}

/** A 4xx (except 408/429) means the request itself is wrong; retrying the same request cannot fix it. */
export function isRetryable(kind: FailureKind): boolean {
  return kind !== 'http_client' && kind !== 'other';
}

export interface RetryPolicy {
  attempts: number; // total tries, ≥ 1
  baseDelayMs: number; // wait before the 2nd try; doubles each time
  maxDelayMs?: number;
}

export interface RetryContext {
  log?: Logger;
  attemptLog?: AttemptRecord[];
  sleep?: (ms: number) => Promise<void>;
}

export const realSleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** Wait before try n+1 (n ≥ 1): base × 2^(n−1), capped. */
export function backoffDelay(policy: RetryPolicy, n: number): number {
  return Math.min(policy.maxDelayMs ?? 5 * 60_000, policy.baseDelayMs * 2 ** (n - 1));
}

/** The error thrown after the last try: the last cause, with a message naming the label and the number of tries. */
export class RetryError extends Error {
  constructor(
    readonly label: string,
    readonly kind: FailureKind,
    readonly tries: number,
    cause: unknown,
  ) {
    super(`${describeError(cause)}${tries > 1 ? ` (after ${tries} tries)` : ''}`, { cause });
    this.name = 'RetryError';
  }
}

export async function withRetry<T>(label: string, policy: RetryPolicy, ctx: RetryContext, fn: (attempt: number) => Promise<T>): Promise<T> {
  const sleep = ctx.sleep ?? realSleep;
  const attempts = Math.max(1, Math.floor(policy.attempts));
  for (let attempt = 1; ; attempt++) {
    const started = Date.now();
    const at = new Date(started).toISOString();
    try {
      const out = await fn(attempt);
      ctx.attemptLog?.push({ label, attempt, at, ms: Date.now() - started, ok: true });
      return out;
    } catch (err) {
      const kind = err instanceof RetryError ? err.kind : classify(err);
      const error = describeError(err);
      ctx.attemptLog?.push({ label, attempt, at, ms: Date.now() - started, ok: false, error, kind });
      if (attempt >= attempts || !isRetryable(kind)) throw err instanceof RetryError ? err : new RetryError(label, kind, attempt, err);
      const wait = backoffDelay(policy, attempt);
      ctx.log?.warn('fetch attempt failed, retrying', { label, attempt, kind, error, wait_ms: wait });
      await sleep(wait);
    }
  }
}
