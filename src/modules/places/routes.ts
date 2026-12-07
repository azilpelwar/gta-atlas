import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { pool } from '../../db/pool.js';
import { placeParams } from './schema.js';
import { getPlace } from './service.js';

export async function placeRoutes(base: FastifyInstance): Promise<void> {
  const app = base.withTypeProvider<ZodTypeProvider>();
  app.get('/places/:id', { schema: { params: placeParams } }, async (req, reply) => {
    const place = await getPlace(pool, req.params.id);
    reply.header('cache-control', 'public, max-age=300');
    return place;
  });
}
