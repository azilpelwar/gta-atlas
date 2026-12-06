import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { pool } from '../../db/pool.js';
import type { Geocoder } from './geocoder.js';
import { searchQuery } from './schema.js';
import { search } from './service.js';

export async function searchRoutes(base: FastifyInstance, geocoder: Geocoder): Promise<void> {
  const app = base.withTypeProvider<ZodTypeProvider>();
  app.get(
    '/search',
    {
      schema: { querystring: searchQuery },
      config: { rateLimit: { max: base.cfg.SEARCH_RATE_LIMIT_MAX, timeWindow: base.cfg.RATE_LIMIT_WINDOW_MS } },
    },
    async (req, reply) => {
      reply.header('cache-control', 'no-store');
      return search(pool, geocoder, req.query.q, base.cfg.GEOCODE_CACHE_TTL_HOURS);
    },
  );
}
