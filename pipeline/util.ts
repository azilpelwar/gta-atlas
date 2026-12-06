import { createHash } from 'node:crypto';

export function slugify(name: string): string {
  return name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
}

export function sha256(data: string | Uint8Array): string {
  return createHash('sha256').update(data).digest('hex');
}

/** Parses numbers as sources write them: "74%", "1,234", "x"/"N/D"/"NA" (hidden), "" (missing). */
export function parseSourceNumber(raw: unknown): { value: number | null; suppressed: boolean } {
  if (raw === null || raw === undefined) return { value: null, suppressed: false };
  if (typeof raw === 'number') return Number.isFinite(raw) ? { value: raw, suppressed: false } : { value: null, suppressed: false };
  const s = String(raw).trim();
  if (s === '' || /^(na|n\/a|null|-)$/i.test(s)) return { value: null, suppressed: false };
  if (/^(x|n\/d|f|\.\.|sp|suppressed)$/i.test(s)) return { value: null, suppressed: true };
  const n = Number(s.replace(/[%,$\s]/g, ''));
  return Number.isFinite(n) ? { value: n, suppressed: false } : { value: null, suppressed: false };
}

export interface Logger {
  info(msg: string, extra?: Record<string, unknown>): void;
  warn(msg: string, extra?: Record<string, unknown>): void;
  error(msg: string, extra?: Record<string, unknown>): void;
}

export const consoleLogger: Logger = {
  info: (msg, extra) => console.log(JSON.stringify({ level: 'info', msg, ...extra })),
  warn: (msg, extra) => console.warn(JSON.stringify({ level: 'warn', msg, ...extra })),
  error: (msg, extra) => console.error(JSON.stringify({ level: 'error', msg, ...extra })),
};

export const silentLogger: Logger = { info: () => undefined, warn: () => undefined, error: () => undefined };

export function todayStamp(d = new Date()): string {
  return d.toISOString().slice(0, 10).replace(/-/g, '');
}

/**
 * Mississauga character areas carry Official Plan type codes ("Applewood NHD", "Airport CC", "DT Core"). Show the
 * plain name for neighbourhoods and spell out the other types. IDs and slugs are built from this display name.
 */
export function misAreaName(raw: string): string {
  const types: Record<string, string> = { CC: 'Corporate Centre', EA: 'Employment Area', SPA: 'Special Purpose Area', MN: 'Major Node', CN: 'Community Node' };
  let n = raw.trim().replace(/\s+/g, ' ').replace(/^DixieDundas\b/, 'Dixie-Dundas');
  if (/^DT /.test(n)) n = `Downtown ${n.slice(3)}`;
  n = n.replace(/ NHD\b/, '');
  n = n.replace(/ (CC|EA|SPA|MN|CN)\b/, (_, t: string) => ` ${types[t]}`);
  return n.replace(/\s+/g, ' ').trim();
}
