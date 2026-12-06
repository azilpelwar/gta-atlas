import { defineConfig } from 'vitest/config';

const DB_DEV_PORT = process.env.DB_DEV_PORT ?? '55432';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts', 'pipeline/**/*.test.ts'],
    globalSetup: ['test/helpers/global-setup.ts'],
    fileParallelism: false,
    testTimeout: 60_000,
    hookTimeout: 180_000,
    env: {
      DATABASE_URL: process.env.TEST_DATABASE_URL ?? `postgres://app:app@localhost:${DB_DEV_PORT}/app_test`,
      NODE_ENV: 'test',
      LOG_LEVEL: 'silent',
      GEOCODER: 'fixture',
      SEED_ON_START: 'false',
      MAILER: 'memory',
    },
  },
});
