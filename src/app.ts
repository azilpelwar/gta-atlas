import Fastify, { type FastifyError, type FastifyInstance } from 'fastify';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import { randomUUID } from 'node:crypto';
import { serializerCompiler, validatorCompiler, type ZodTypeProvider } from 'fastify-type-provider-zod';
import { config as defaultConfig, type Config } from './config.js';
import { pool } from './db/pool.js';
import { registerErrorHandler } from './plugins/error-handler.js';
import { errorBody } from './lib/errors.js';
import { metaRoutes } from './modules/meta/routes.js';
import { areaRoutes } from './modules/areas/routes.js';
import { searchRoutes } from './modules/search/routes.js';
import { nearbyRoutes } from './modules/nearby/routes.js';
import { reportRoutes } from './modules/reports/routes.js';
import { placeRoutes } from './modules/places/routes.js';
import { createGeocoder, type Geocoder } from './modules/search/geocoder.js';

export interface AppOptions {
  config?: Partial<Config>;
  geocoder?: Geocoder;
  /** Tests capture the real log output here (privacy checks); production logs to stdout. */
  logStream?: NodeJS.WritableStream;
}

declare module 'fastify' {
  interface FastifyInstance {
    cfg: Config;
  }
}

export async function buildApp(opts: AppOptions = {}): Promise<FastifyInstance> {
  const cfg: Config = { ...defaultConfig, ...opts.config };
  const app = Fastify({
    logger: {
      level: cfg.LOG_LEVEL,
      ...(opts.logStream ? { stream: opts.logStream } : {}),
      // Search queries, report bodies and emails are never logged (SPEC.md §11 Privacy, §16 Security).
      redact: {
        paths: ['req.headers.authorization', 'req.headers.cookie', 'req.body', 'req.query', 'body.email', 'email'],
        censor: '[redacted]',
      },
      serializers: {
        req(req) {
          // Log the route path only, never the query string.
          return { method: req.method, url: req.url.split('?')[0], id: req.id };
        },
        // Errors keep their type, code, message and stack only: driver errors carry extra fields (pg `detail`,
        // `where`, `parameters`; a failed fetch's URL) that can hold a search query or an email.
        err(err: FastifyError) {
          return { type: err.name, code: err.code, statusCode: err.statusCode, message: err.message, stack: err.stack ?? '' };
        },
      },
    },
    bodyLimit: 100 * 1024,
    // Long path params reach zod and get a 400 (malformed id) instead of Fastify's bare 414.
    routerOptions: { maxParamLength: 2048 },
    trustProxy: cfg.TRUST_PROXY,
    genReqId: (req) => {
      const header = req.headers['x-request-id'];
      return typeof header === 'string' && /^[\w-]{1,64}$/.test(header) ? header : randomUUID();
    },
  }).withTypeProvider<ZodTypeProvider>();

  app.decorate('cfg', cfg);
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  app.addHook('onSend', async (req, reply) => {
    reply.header('x-request-id', req.id);
  });

  await app.register(helmet, {
    contentSecurityPolicy: { directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } },
  });
  // The web container proxies /api, so browsers never need CORS (SPEC.md §16 Security).
  await app.register(cors, { origin: false });
  await app.register(rateLimit, {
    global: true,
    max: cfg.RATE_LIMIT_MAX,
    timeWindow: cfg.RATE_LIMIT_WINDOW_MS,
    errorResponseBuilder: (_req, ctx) => {
      const err = new Error('Too many requests') as Error & { statusCode: number; retryAfter: string };
      err.statusCode = 429;
      err.retryAfter = ctx.after;
      return err;
    },
  });

  registerErrorHandler(app);

  app.get('/health', async (_req, reply) => {
    try {
      await pool.query('SELECT 1');
    } catch {
      return reply.status(503).send(errorBody('INTERNAL', 'Database unavailable'));
    }
    return reply.type('application/json').send('{"status":"ok"}');
  });

  const geocoder = opts.geocoder ?? createGeocoder(cfg);
  await app.register(metaRoutes);
  await app.register(areaRoutes);
  await app.register(async (scope) => searchRoutes(scope, geocoder));
  await app.register(nearbyRoutes);
  await app.register(reportRoutes);
  await app.register(placeRoutes);

  return app;
}
