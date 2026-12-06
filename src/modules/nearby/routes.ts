import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { pool } from '../../db/pool.js';
import { nearbyQuery } from './schema.js';
import { nearby } from './service.js';

export async function nearbyRoutes(base: FastifyInstance): Promise<void> {
  const app = base.withTypeProvider<ZodTypeProvider>();
  app.get('/nearby', { schema: { querystring: nearbyQuery } }, async (req, reply) => {
    reply.header('cache-control', 'public, max-age=300');
    return nearby(pool, req.query.lat, req.query.lng);
  });
}
