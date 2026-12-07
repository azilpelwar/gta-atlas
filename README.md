# GTA Atlas

A free, no-login map for comparing neighbourhoods in Toronto, Mississauga, Brampton and Durham Region using public
government data, in English and French: safety,
schools, transit, housing costs, families, parks, noise, flood risk and more. Pick what matters to you and the map
colours every area by how well it matches, ranked within each city. Served at atlas.zilpelwar.com.

![Map](docs/screenshots/map.png)

| Area panel | Compare across cities | Mississauga, dark theme |
|---|---|---|
| ![Area panel](docs/screenshots/area-panel.png) | ![Compare](docs/screenshots/compare.png) | ![Dark](docs/screenshots/mississauga-dark.png) |

| All areas | Phone |
|---|---|
| ![All areas](docs/screenshots/areas.png) | ![Phone](docs/screenshots/mobile.png) |

Phase 2 (CR-1):

| Brampton and Durham Region | Durham tract panel | Development applications | French |
|---|---|---|---|
| ![Four cities](docs/screenshots/p2-four-cities.png) | ![Durham](docs/screenshots/p2-durham-panel.png) | ![Development applications](docs/screenshots/p2-dev-apps.png) | ![French](docs/screenshots/p2-french.png) |

## Quick start

```bash
docker compose up --build
```

- Map: http://localhost:8080
- API: http://localhost:3000 (loopback only), or http://localhost:8080/api through the web container

The first start seeds a data version from the bundled fixtures (about 20 s), so the map works offline. To load real
data, see [Data pipeline](#data-pipeline).

```bash
curl -s localhost:3000/health                         # {"status":"ok"}
curl -s localhost:3000/meta | jq '.version, (.areas_index | length)'
curl -s localhost:3000/areas/tor_nbhd_095 | jq '.name, .population'
curl -s "localhost:3000/search?q=annex" | jq '.results[0]'
curl -s "localhost:3000/nearby?lat=43.67&lng=-79.40" | jq '.area.name, .schools.elementary[0].name'
```

## What is in it

| Part | Where | What |
|---|---|---|
| API | `src/` | Fastify 5 + zod, Postgres 16 + PostGIS. Read-only except `POST /reports`. See [docs/API.md](docs/API.md). |
| Web | `web/` | React 19 + Vite + Tailwind (harness design system), MapLibre with PMTiles. Served by nginx with a strict CSP. |
| Pipeline | `pipeline/` | Fetch → validate → stage → SQL transforms → vector tiles, area JSON, pre-rendered area pages → staged version → approve. |
| Config | `config/` | `sources.yaml` (every dataset, URL, licence), `layers.yaml` (24 layers), `layers.fr.yaml` (French labels), `census.yaml`, `rates.yaml`, `schedule.cron`. |

## Data pipeline

Every run builds a new data version beside the live one; nothing users see changes until it is approved.

```bash
# Real data (needs network access to the sources in config/sources.yaml)
docker compose run --rm -e PIPELINE_MODE=live app node dist/pipeline/run.js build --mode live
docker compose run --rm app node dist/pipeline/run.js versions
docker compose run --rm app node dist/pipeline/run.js check v20261206-8     # spec-check gate only, no publish
docker compose run --rm app node dist/pipeline/run.js approve v20261206-8
docker compose run --rm app node dist/pipeline/run.js rollback
docker compose run --rm app node dist/pipeline/run.js report     # why sources failed in the last live build
```

On a dev machine the same jobs run with `npm run pipeline -- build --mode live`. A source that fails keeps its
last good file and its layer is marked stale; a source that has never loaded shows "Not available", never 0
(docs/DECISIONS.md D-127). Each request is retried with backoff (3 tries; `PIPELINE_RETRY_ATTEMPTS`,
`PIPELINE_RETRY_BASE_MS`, `PIPELINE_OVERPASS_RETRY_BASE_MS`), and every live build writes a fetch report to
`raw/_reports/latest.md` with each failed source's cause, every try and what to do (D-153). Host cron lines for the refresh schedule are in `config/schedule.cron`.

**Publication gate (D-172).** `approve` (by hand, or `build --approve` from cron) first runs the spec check
(docs/SPEC-CHECK.md) against the exact version it is about to publish. A gap that is not listed in
`config/spec-check.yaml` `accepted:` with a decision or blocker id blocks the publication: the last good version
stays live, the build exits 1 with status `blocked`, the alert email lists the gaps, and the report is in
`<data>/<version>/spec-check.md`. To publish anyway, record the decision (docs/DECISIONS.md) or blocker
(docs/auto/BLOCKERS.md) first, add the gap to `accepted:` with that id, rebuild the image and run `approve` again.

**Real data loaded so far:** Toronto neighbourhood boundaries and 2021 profiles (158), Mississauga character areas
(57) and the City's 2021 census by character area (39 match; employment areas have no census rows), Peel and Durham
census tracts with 2021 census values from the StatCan census profile API (Brampton 122, Durham 143, Mississauga 147),
Peel 2021 crime rate by tract, Brampton secondary plans and Durham municipalities and communities (for tract names),
TPS major crime and KSI collisions, City of Toronto development applications, Ontario school EQAO results, Toronto
and Mississauga parks, OpenStreetMap amenities and parks.
**Not loaded yet** (no reachable file; they show "Not available"): Toronto census tract polygons, Durham crime,
hospitals, child care, GTFS, Metrolinx, airport noise contours, TRCA/CVC flood maps, CMHC rents, building permits,
broadband, heat and tree canopy. See docs/auto/BLOCKERS.md for what each needs.

## Tests and checks

| Command | What |
|---|---|
| `make check` | Lint, typecheck, API + pipeline tests (Vitest against real Postgres), web lint/typecheck/component tests, Playwright end-to-end with axe |
| `npm test` | API and pipeline tests only (needs `make db`) |
| `make e2e` | Playwright + axe only |
| `make load` | k6 on an isolated stack; results in docs/ARCHITECTURE.md (p95 107 ms at 50 VUs) |
| `make redteam` | Black-box attacks on the running app; results in docs/REDTEAM.md |

## Configuration

Every variable has a safe default (`src/config.ts`); copy `.env.example` to `.env` on the server.

| Variable | Default | Purpose |
|---|---|---|
| `PIPELINE_MODE` | `fixtures` | `live` downloads real data |
| `AUTO_APPROVE` | off | Non-census builds go live without `approve` |
| `GEOCODER`, `GEOCODER_URL` | `photon`, public Photon | Address search (only addresses are sent, never logged); the pipeline also geocodes child care addresses with it |
| `PIPELINE_GEOCODE_DELAY_MS` | `1100` | Pause between pipeline geocoding requests (Photon fair use); results are cached in `raw/` |
| `PIPELINE_MAX_COVERAGE_DROP` | `0.1` | A city/metric coverage drop above this holds a live build from auto-approve |
| `MAILER`, `SMTP_URL`, `ALERT_EMAIL_TO` | `console` | Pipeline alerts and the daily report digest |
| `RATE_LIMIT_MAX`, `SEARCH_RATE_LIMIT_MAX`, `REPORT_RATE_LIMIT_MAX` | 300/min, 60/min, 5 per 10 min | Per-IP limits |
| `TRUST_PROXY` | `false` (compose: `loopback,uniquelocal`) | Peers allowed to set `X-Forwarded-For`; `true` is refused |
| `REAL_IP_FROM` | `127.0.0.1/32` | Your reverse proxy in front of the web container |
| `BASEMAP_ORIGIN` | OpenFreeMap | Basemap host, also added to the CSP |
| `ATLAS_IMAGE_PREFIX`, `ATLAS_TAG` | `gta-atlas`, `local` | Image names for registry deploys |

## Deploying

GitHub Actions (`.github/workflows/`): `ci.yml` runs `make check` and a secret scan on every PR; `images.yml`
pushes SHA-tagged images to GHCR on merge to main and deploys to staging if `STAGING_*` secrets exist;
`deploy.yml` promotes a chosen SHA to production over SSH (`PROD_HOST`, `PROD_USER`, `PROD_SSH_KEY`);
`weekly.yml` scans images and dependencies. Put only port 8080 behind your TLS proxy and set `REAL_IP_FROM` to it.

Production (atlas.zilpelwar.com) runs on a shared arm64 server behind Nginx Proxy Manager, from files copied with
`deploy/push.sh` (no git checkout there); a 05:00 cron job pulls new `main` images and restarts only when they
changed. Setup, updates, scheduled jobs and the privacy check are in [docs/DEPLOY.md](docs/DEPLOY.md) (D-188).

**Search privacy at the edge (operator check, D-171).** The `web` container logs paths without query strings, and
the API never logs queries. Your TLS proxy or CDN in front of port 8080 is not in this repo and keeps its own access
log, which by default records full URLs, including `/api/search?q=<address>` and `/api/nearby?lat=…&lng=…`. Configure
it to log the path without the query string (for nginx, a format built on `$uri` instead of `$request`; for
Caddy, a `filter` log encoder on `request>uri`; or turn its access log off), then check it once: search the site for
a made-up marker word and confirm the word is not in the proxy's log. This repo cannot verify that proxy.

## Docs

[API](docs/API.md) · [Architecture](docs/ARCHITECTURE.md) · [Decisions](docs/DECISIONS.md) ·
[Screens](docs/SCREENS.md) · [Red team](docs/REDTEAM.md) · [Plan](docs/PLAN.md) · [Changelog](CHANGELOG.md) ·
[Phase 2 spec](docs/specs/PHASE-2.md) · [Change requests](docs/CHANGE-REQUESTS.md)

## Known limitations

- Several layers have no live source yet (list above); they stay in the dock and read "Not available".
- Peel crime by tract is 2021 only and not directly comparable with Toronto Police data; Durham has no crime layer.
- York Region and Halton Region are not covered yet (no reachable census tract polygons).
- Durham Region has no property tax estimate (rates differ by municipality).
- Pre-rendered area pages and source names stay English in French mode.
- Density uses each area's boundary area, so waterfront areas read slightly low (D-129).
- Rate limits are per process, in memory.
- Overpass (OpenStreetMap) mirrors are often overloaded; the pipeline then reuses the last good OSM extract.

## How this was built

With the [agent-harness](https://github.com/azilpelwar/agent-harness) stack and workflow, unchanged, in auto mode:
spec → plan → scaffold → API slices → UI screens → edge cases → security → load → red team → docs. Every judgement
call is logged in docs/DECISIONS.md and docs/auto/.
