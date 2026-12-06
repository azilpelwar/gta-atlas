import { defineConfig, devices } from '@playwright/test';

/**
 * End-to-end tests against the real API and Postgres (harness ui rule). Playwright starts both servers itself:
 * the API on :3000 (database app_e2e, seeded from the bundled fixtures on first start, fixture geocoder) and the
 * Vite dev server on :5173, which serves the tile archives from the same data directory.
 * Already-running dev servers are reused.
 */
const DB_PORT = process.env.DB_DEV_PORT ?? '55432';
const E2E_DB = `postgres://app:app@127.0.0.1:${DB_PORT}/app_e2e`;
const DATA_DIR = '.harness/e2e-data';

export default defineConfig({
  testDir: './e2e',
  timeout: 45_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: [['list']],
  use: {
    baseURL: 'http://127.0.0.1:5173',
    trace: 'retain-on-failure',
    // Skips fade-in animations, so axe never measures contrast mid-fade.
    contextOptions: { reducedMotion: 'reduce' },
    launchOptions: { args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] },
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } } }],
  webServer: [
    {
      command: `npx tsx -e "import('./test/helpers/global-setup.ts').then((m) => m.ensureDatabase('${E2E_DB}'))" && npx tsx src/server.ts`,
      cwd: '..',
      url: 'http://127.0.0.1:3000/meta',
      reuseExistingServer: true,
      timeout: 240_000,
      env: { DATABASE_URL: E2E_DB, DATA_DIR, RAW_DIR: '.harness/e2e-raw', SEED_ON_START: 'true', PIPELINE_MODE: 'fixtures', GEOCODER: 'fixture', MAILER: 'memory', PORT: '3000', LOG_LEVEL: 'warn' },
    },
    {
      command: 'npx vite --host 127.0.0.1 --port 5173 --strictPort',
      url: 'http://127.0.0.1:5173',
      reuseExistingServer: true,
      timeout: 60_000,
      env: { ATLAS_DATA_DIR: `../${DATA_DIR}` },
    },
  ],
});
