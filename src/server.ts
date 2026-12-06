import { buildApp } from './app.js';
import { config } from './config.js';
import { migrate } from './db/migrate.js';
import { pool } from './db/pool.js';
import { seedIfEmpty } from './seed.js';

async function main(): Promise<void> {
  await migrate(config.DATABASE_URL);
  const app = await buildApp();
  await app.listen({ port: config.PORT, host: config.HOST });

  // AC-21 / D-114: a fresh clone gets fixture data without blocking health.
  if (config.SEED_ON_START) {
    seedIfEmpty(app.log).catch((err) => app.log.error({ err }, 'seed failed'));
  }

  const shutdown = async (signal: string) => {
    app.log.info({ signal }, 'shutting down');
    await app.close();
    await pool.end();
    process.exit(0);
  };
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
