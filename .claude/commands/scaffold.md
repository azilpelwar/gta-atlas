---
description: "Create the runnable app skeleton (API, plus the web UI if docs/SCREENS.md exists) with docker compose, migrations, health check, tests"
---

# /scaffold

Create the runnable skeleton described in AGENTS.md. No business endpoints yet — only the health route.
Ports and the health route come from `harness.env` (`APP_PORT`, `HEALTH_PATH`, `HEALTH_BODY`, `WEB_PORT`, `DB_DEV_PORT`),
which `/spec-to-plan` set from SPEC.md. Below, `3000`, `/health`, `8080` and `55432` mean those values: write the real ones.
Write all code now; do not copy from elsewhere (except the design-system files from `harness/design/`, step 13).

## Create
1. `package.json` (type: module) with scripts: `dev`, `build` (tsc), `start` (node dist/server.js),
   `test` (vitest run), `lint`, `typecheck` (tsc --noEmit), `format`. Install the stack from AGENTS.md.
2. `tsconfig.json` (strict, NodeNext, outDir dist), ESLint flat config (ignores `web/` and `harness/`, which are
   not part of the API build), Prettier config, `vitest.config.ts`
   (globalSetup runs migrations on `app_test`, `fileParallelism: false`; `DATABASE_URL` defaults to
   `TEST_DATABASE_URL` or `postgres://app:app@localhost:<DB_DEV_PORT>/app_test`).
3. `src/config.ts` — zod-parsed env with defaults: `PORT=3000`, `DATABASE_URL=postgres://app:app@db:5432/app`,
   `JWT_SECRET=dev-only-change-me`, `DB_POOL_MAX=20`, `LOG_LEVEL=info`, `RATE_LIMIT_MAX=300`. Later slices add one
   env var per timer the spec defines (hold TTLs, retry backoff, sweep intervals; `harness/rules/correctness.md`).
4. `src/db/pool.ts` (Pool + `withTransaction`, statement_timeout 5s), `src/db/migrate.ts`
   (creates `schema_migrations`, takes `pg_advisory_lock`, applies `migrations/*.sql` in order, each in a transaction).
5. `src/app.ts` `buildApp()`: zod type provider, helmet, cors, rate-limit, request-id, pino with `redact`
   for authorization/password fields, global error handler (shape from api-contract rule), 404 handler, `GET <HEALTH_PATH>`
   that runs `SELECT 1` and returns exactly `HEALTH_BODY` with `application/json` (`make fresh-clone` checks it byte for byte).
6. `src/server.ts`: run migrations → build app → listen on `0.0.0.0:PORT`; SIGTERM/SIGINT → close app, end pool.
7. `migrations/001_init.sql`: `CREATE EXTENSION IF NOT EXISTS pgcrypto;` only (tables come per slice).
8. `Dockerfile`: multi-stage, `node:22-alpine`, `npm ci`, build, run as non-root `node` user, `CMD ["node","dist/server.js"]`.
9. `docker-compose.yml`:
   - `db`: `postgres:16-alpine`, env `POSTGRES_USER/PASSWORD/DB=app`, healthcheck `pg_isready -U app`,
     named volume, init script `docker/db-init.sql` creating database `app_test`, **no host port** (a reviewer's
     machine may already run Postgres on 5432).
   - `app`: build `.`, ports `3000:3000`, env with the committed defaults above,
     `depends_on: db: condition: service_healthy`, healthcheck hitting the health route, `restart: unless-stopped`.
   - `docker-compose.dev.yml` (local tests only): publishes `db` on `127.0.0.1:<DB_DEV_PORT>:5432`. The Makefile
     always uses both files for local work; a fresh clone uses `docker-compose.yml` alone.
10. `.dockerignore` (node_modules, dist, .git, .harness), `.env.example` documenting every variable.
11. `test/health.test.ts` + `test/helpers/` (app factory, db reset).

## Web UI — only if `docs/SCREENS.md` exists
If `docs/SCREENS.md` does not exist, skip this section entirely: the project is API-only.
Otherwise read `harness/rules/ui.md` and the Frontend profile in AGENTS.md, then create `web/` as its own package:

12. `web/package.json` (type: module) with scripts: `dev` (vite), `build` (tsc -b && vite build), `preview`,
    `lint`, `typecheck` (tsc --noEmit), `test` (vitest run), `e2e` (playwright test). Install the Frontend profile.
13. Vite + React + TypeScript (strict) + Tailwind (with `@tailwindcss/forms`). `vite.config.ts` proxies `/api` →
    `http://localhost:3000` (rewriting away the `/api` prefix) so the browser never needs CORS, and maps the
    `@/` alias to `src/`. Vitest with jsdom + Testing Library setup.
    **Design system** (read `harness/rules/design-system.md`): copy, do not rewrite,
    `harness/design/tokens.css` → `web/src/styles/tokens.css`, `harness/design/tailwind.preset.cjs` →
    `web/tailwind.preset.cjs`, `harness/design/tokens.ts` → `web/src/design/tokens.ts`,
    `harness/design/components/*` → `web/src/components/ui/`. `web/tailwind.config.cjs` uses the preset;
    `web/src/index.css` starts with `@import './styles/tokens.css';` then the three `@tailwind` directives.
    `main.tsx` imports `@fontsource/inter/400.css`, `@fontsource/inter/500.css` and `./index.css`.
    `web/index.html` gets the no-flash theme script from the rule's "App shell" section.
14. `web/src/`: `main.tsx`, `router.tsx` (one route per screen, plus a not-found route), `api/client.ts` and
    `api/types.ts` (see ui.md), a `QueryClientProvider`, the app shell built from the kit's `AppShell` (brand
    with the app's name from SPEC.md, nav from docs/SCREENS.md, logout as a ghost button), and a placeholder
    `pages/Home.tsx` in a `PageShell` that calls `GET /health` through the client and shows the result with
    the kit's loading, error and success patterns.
15. `web/src/pages/Home.test.tsx`: loading, error and success states with the client mocked.
16. Playwright: `web/playwright.config.ts` with two `webServer`s it starts itself, the API (`npm run dev` in the
    repo root, `DATABASE_URL=postgres://app:app@localhost:<DB_DEV_PORT>/app_e2e`, port 3000) and the web dev server
    (port 5173), `reuseExistingServer: true`, chromium only. Add `app_e2e` to `docker/db-init.sql`.
    `web/e2e/home.spec.ts`: home page loads, shows "ok" from /health, axe scan has no serious/critical violations,
    screenshot to `../.harness/screenshots/home.png`.
17. `web/Dockerfile`: multi-stage, build with `node:22-alpine`, serve `dist/` with `nginx:alpine`.
    `web/nginx.conf`: SPA fallback (`try_files $uri /index.html`) and `location /api/ { proxy_pass http://app:3000/; }`.
18. `docker-compose.yml`: add `web` (build `./web`, ports `8080:80`, `depends_on: app: condition: service_healthy`).
    The API stays on 3000 for API clients; people use the UI on 8080.
19. `web/.dockerignore`. Install the browser once: `npx --prefix web playwright install chromium`.

## Verify — do not finish until all pass
- `npm run lint && npm run typecheck && npm test`
- `docker compose up -d --build` then `curl -fsS localhost:<APP_PORT><HEALTH_PATH>` returns `HEALTH_BODY`, then
  `docker compose down`. Then `make fresh-clone` (after the human commits) passes.
- If `web/` was created: `make check` (includes web lint, typecheck, component tests and e2e), and with the
  stack up, `curl -fsS localhost:8080/` returns the page and `curl -fsS localhost:8080/api/health` returns ok.
  The "What to test yourself" UI line is: open http://localhost:8080, expect the app shell and "API: ok",
  toggle the theme (light/dark both readable, no flash on reload), plus the screenshot path.
- Do not commit. Review flag: 🟢 GLANCE AND APPROVE (only `docker-compose.yml` ports/env and `.env.example` deserve a look).
  End with the "Ready to commit" block, suggested message `chore: scaffold app skeleton`.
