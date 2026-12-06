import type { FastifyInstance } from 'fastify';
import { buildApp, type AppOptions } from '../../src/app.js';
import { createGeocoder } from '../../src/modules/search/geocoder.js';
import { config } from '../../src/config.js';

export async function testApp(opts: AppOptions = {}): Promise<FastifyInstance> {
  const app = await buildApp({ geocoder: createGeocoder({ ...config, GEOCODER: 'fixture' }), ...opts });
  await app.ready();
  return app;
}

/** Each test file gets its own client IP so per-IP rate limits never leak between tests. */
let n = 0;
export function ip(): string {
  n += 1;
  return `10.0.${Math.floor(n / 250)}.${(n % 250) + 1}`;
}
