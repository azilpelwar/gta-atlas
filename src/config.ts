import { z } from 'zod';

const bool = z
  .string()
  .optional()
  .transform((v) => v === 'true' || v === '1');

const schema = z.object({
  NODE_ENV: z.string().default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  HOST: z.string().default('0.0.0.0'),
  DATABASE_URL: z.string().default('postgres://app:app@db:5432/app'),
  DB_POOL_MAX: z.coerce.number().int().min(1).max(200).default(20),
  DB_STATEMENT_TIMEOUT_MS: z.coerce.number().int().min(100).default(5000),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  // Which peers may set X-Forwarded-For (D-131): "false" (default), or a comma list of addresses, CIDRs or the
  // names loopback / linklocal / uniquelocal. Never "true": that lets any client pick its own IP and dodge rate limits.
  TRUST_PROXY: z
    .string()
    .optional()
    .transform((v) => {
      const s = (v ?? '').trim();
      if (s === '' || s === 'false' || s === '0') return false as const;
      if (s === 'true' || s === '1') throw new Error('TRUST_PROXY=true trusts every client; list the proxy addresses instead (e.g. uniquelocal)');
      return s.split(',').map((x) => x.trim()).filter(Boolean);
    }),
  // Rate limits (D-111). Windows in ms.
  RATE_LIMIT_MAX: z.coerce.number().int().min(1).default(300),
  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().min(1000).default(60_000),
  SEARCH_RATE_LIMIT_MAX: z.coerce.number().int().min(1).default(60),
  REPORT_RATE_LIMIT_MAX: z.coerce.number().int().min(1).default(5),
  REPORT_RATE_LIMIT_WINDOW_MS: z.coerce.number().int().min(1000).default(600_000),
  // Geocoder (D-112)
  GEOCODER: z.enum(['photon', 'nominatim', 'none', 'fixture']).default('photon'),
  GEOCODER_URL: z.string().default('https://photon.komoot.io/api'),
  GEOCODER_TIMEOUT_MS: z.coerce.number().int().min(100).default(4000),
  GEOCODE_CACHE_TTL_HOURS: z.coerce.number().int().min(1).default(720),
  // Data
  DATA_DIR: z.string().default('./data'),
  RAW_DIR: z.string().default('./raw'),
  CONFIG_DIR: z.string().default('./config'),
  FIXTURES_DIR: z.string().default('./fixtures'),
  SEED_ON_START: bool,
  PIPELINE_MODE: z.enum(['fixtures', 'live']).default('fixtures'),
  PIPELINE_CONTACT_EMAIL: z.string().default(''),
  PIPELINE_FETCH_TIMEOUT_MS: z.coerce.number().int().min(1000).default(120_000),
  // Download retries (pipeline/retry.ts): tries per request, and the wait before the 2nd try (doubles each time).
  PIPELINE_RETRY_ATTEMPTS: z.coerce.number().int().min(1).max(10).default(3),
  PIPELINE_RETRY_BASE_MS: z.coerce.number().int().min(0).default(2000),
  // The public OpenStreetMap (Overpass) servers shed load with 502/504: wait longer between rounds over the mirrors.
  PIPELINE_OVERPASS_RETRY_BASE_MS: z.coerce.number().int().min(0).default(30_000),
  AUTO_APPROVE: bool,
  KEEP_VERSIONS: z.coerce.number().int().min(1).default(5),
  // Mail (P-1)
  MAILER: z.enum(['console', 'smtp', 'memory']).default('console'),
  SMTP_URL: z.string().default(''),
  ALERT_EMAIL_TO: z.string().default(''),
  ALERT_EMAIL_FROM: z.string().default('GTA Atlas <atlas@localhost>'),
  REPORT_RETENTION_DAYS: z.coerce.number().int().min(1).default(365),
});

export type Config = z.infer<typeof schema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  return schema.parse(env);
}

export const config: Config = loadConfig();
