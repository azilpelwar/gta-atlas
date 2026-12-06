import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { pool } from '../../db/pool.js';
import { reportBody } from './schema.js';
import { createReport } from './service.js';

export async function reportRoutes(base: FastifyInstance): Promise<void> {
  const app = base.withTypeProvider<ZodTypeProvider>();
  app.post(
    '/reports',
    {
      schema: { body: reportBody },
      config: { rateLimit: { max: base.cfg.REPORT_RATE_LIMIT_MAX, timeWindow: base.cfg.REPORT_RATE_LIMIT_WINDOW_MS } },
    },
    async (req, reply) => reply.status(201).send(await createReport(pool, req.body)),
  );
}
