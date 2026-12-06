# Red team report

**Date:** 2026-12-06. **Target:** the full stack from images (`docker compose up -d`, fresh volumes), real data
version `v20261206-8` seeded on boot. **Suite:** `redteam/run.sh` (one module per area in `redteam/probes/`).

Env used, because the report limit (5 per 10 minutes per IP) would otherwise turn most report probes into 429s:

| Pass | App env | Areas |
|---|---|---|
| 1 | `REPORT_RATE_LIMIT_MAX=1000 SEARCH_RATE_LIMIT_MAX=1000` | conformance, security, web, logs |
| 2 | defaults (app container recreated, so in-memory limits start empty) | limits |

**Result:** 75 probes, 75 pass after the fixes below.

## Fresh boot

| Check | Result |
|---|---|
| `docker compose down -v && up -d`: `/health` = `{"status":"ok"}` | 9 s |
| First data version seeded and `/meta` 200 | 17 s (boot deadline 180 s) |
| All three containers healthy (db, app, web) | yes |
| Recreate the app container: comes back, reports survive (4 before, 4 after) | yes |
| Warnings in app logs | one Fastify deprecation (`maxParamLength`), fixed by moving it to `routerOptions` |

## Failures found and fixed

| Probe | Expected (SPEC line) | Before | After | Regression test |
|---|---|---|---|---|
| Compare a Toronto neighbourhood with a Mississauga character area | 200, `mixed_cities: true`, banner (SPEC.md:408 E-17) | 400 "mixed units": only census tracts could cross cities, so the UI's Compare button failed for a Toronto + Mississauga pair | 200, `mixed_cities: true` (D-130) | `test/areas.test.ts` "allows a Toronto neighbourhood with a Mississauga character area" |
| `GET /search?q=%00%00abc` | 200 or 400 (SPEC.md:690) | 500 (Postgres rejects NUL in text) | 400 `VALIDATION_ERROR` | `test/search.test.ts` |
| `POST /reports` with NUL in `comment` | 400 (SPEC.md:693) | 500 | 400 `VALIDATION_ERROR` | `test/reports.test.ts` "returns 400, not 500, for a comment containing NUL" |
| `GET /areas/<300 characters>` | 400 malformed id (SPEC.md:688) | 414 with no error body (Fastify path param limit 100) | 400 `VALIDATION_ERROR` | `test/areas.test.ts` malformed ids |

The UI also stopped mixing kinds: adding a census tract to a comparison of neighbourhoods (or the reverse) starts a
new comparison with a toast, instead of calling the API with a pair it refuses.

## What passed (summary)

- Every route and status in SPEC.md §15: `/health`, `/meta` (+ ETag 304), `/areas/:id` (200, 404, 400 for five
  malformed ids incl. SQL and path traversal), compare (ordered, >3, duplicates, empty, CT + neighbourhood → 400),
  `/search` (3–200 chars after trimming, ≤ 6 results, areas first, PO box notice), `/nearby` (Toronto, Brampton
  `covered:false`, Ottawa `OUT_OF_COVERAGE`, NaN, Infinity, 1e400, missing params).
- Reports: mass assignment of `id`/`status`/`created_at` ignored; email never echoed; honeypot → `REJECTED`; 1,000
  chars accepted, 1,001 and whitespace-only rejected; SQL and `<script>` stored as text; malformed JSON, wrong
  content type, array body, `__proto__` and a 200 kB body (→ 413) all return the error shape.
- Search injection strings (`' OR 1=1`, `pg_sleep`, HTML, unbalanced parentheses) answer in < 15 ms.
- Headers: API has helmet CSP and `nosniff`, no `x-powered-by`, no cookies, no CORS for other origins. Web has a
  strict CSP (`default-src 'self'`, script hash, no `unsafe-inline` scripts, `frame-ancestors 'none'`),
  `nosniff`, a referrer policy, no cookies; unknown area slug → 404; encoded path traversal → 400.
- Limits (defaults): 5 reports accepted then 429 `RATE_LIMITED` with `retry-after`; 80 parallel searches → 20 × 429.
- Log scan: the search query and the report email the probes sent are absent from `docker compose logs app`; no
  JWT-like strings, private keys or stack traces.

## Accepted risks

- **Rate limits are per process and in memory.** A restart clears them and two app replicas would each allow the
  full quota. Fine for one container on one server (SPEC.md hosting); documented in ARCHITECTURE.md.
- **`npm audit --omit=dev`: moderate findings only, no high or critical.** They come through `exceljs` (glob, uuid),
  used by the pipeline to read the City's XLSX profile. The pipeline never passes user input to glob or uuid. The
  web bundle has 0 findings.
- **Port 3000 is published** by docker-compose.yml so the API can be called directly as in docs/API.md. On the
  production server, put only the web container (8080) behind the reverse proxy, or bind 3000 to 127.0.0.1.

## Load (same day, see ARCHITECTURE.md Performance)

5,245 requests in 45 s at 50 VUs plus 300 parallel report writes: 0% failed, p95 107 ms overall, `/meta` p95 7 ms,
`/areas/:id` p95 44 ms. `load/verify.sql`: no orphan or duplicate reports, exactly one live version.
