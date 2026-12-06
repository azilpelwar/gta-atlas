import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { pool } from '../../db/pool.js';
import { areaParams, compareQuery } from './schema.js';
import { compareAreas, getArea } from './service.js';

export async function areaRoutes(base: FastifyInstance): Promise<void> {
  const app = base.withTypeProvider<ZodTypeProvider>();
  app.get('/areas/:id', { schema: { params: areaParams } }, async (req, reply) => {
    const rec = await getArea(pool, req.params.id);
    reply.header('cache-control', 'public, max-age=300');
    return rec;
  });
  app.get('/areas', { schema: { querystring: compareQuery } }, async (req, reply) => {
    const out = await compareAreas(pool, req.query.ids);
    reply.header('cache-control', 'public, max-age=300');
    return out;
  });
}
