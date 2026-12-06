import type { FastifyInstance } from 'fastify';
import { pool } from '../../db/pool.js';
import { getLive } from './live.js';

export async function metaRoutes(app: FastifyInstance): Promise<void> {
  app.get('/meta', async (req, reply) => {
    const live = await getLive(pool);
    reply.header('etag', live.etag);
    reply.header('cache-control', 'public, max-age=60, must-revalidate');
    const inm = req.headers['if-none-match'];
    if (typeof inm === 'string' && inm.split(',').some((t) => t.trim() === live.etag)) {
      return reply.status(304).send();
    }
    return reply.type('application/json; charset=utf-8').send(live.json);
  });
}
