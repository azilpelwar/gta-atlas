# Build plan

Order: scaffold → pipeline core (it produces the data every endpoint reads) → API slices → screens → hardening.
There are no accounts, so the harness's auth and ownership tests do not apply (SPEC.md §16 Testing).

| # | Slice | Covers | Status |
|---|---|---|---|
| 1 | scaffold | package, config, pool, migrate, health, compose (db/app/web), web skeleton | todo |
| 2 | data model | migration 002: data_versions, areas, area_metrics, area_breakdowns, pois, overlays, sources, geocode_cache, reports | todo |
| 3 | pipeline core | config loader (layers, sources, rates, census), fetch with provenance, validation, staging loads, transforms, scoring, versioning, approve/rollback, alerts | todo |
| 4 | pipeline build | PMTiles writer + ST_AsMVT tiles, area JSON, area pages, sitemap | todo |
| 5 | fixtures + seed | fixture extracts for every source, golden outputs, seed on start | todo |
| 6 | meta | `GET /meta` | todo |
| 7 | areas | `GET /areas/:id`, `GET /areas?ids=` | todo |
| 8 | search | `GET /search` with geocoder adapters and cache | todo |
| 9 | nearby | `GET /nearby` | todo |
| 10 | reports | `POST /reports`, daily digest job | todo |
| 11 | ui: map | map, dock, legend, overlays, tooltip, welcome, priorities, URL state | todo |
| 12 | ui: panel | area panel, nearby, costs calculator, report form, share | todo |
| 13 | ui: compare | compare tray and sheet | todo |
| 14 | ui: content pages | areas list, sources, methodology, about, privacy, disclaimer, accessibility, not found | todo |
| 15 | real data | live adapters run against the real portals where reachable | todo |
| 16 | hardening | edge cases, security audit, load test, red team | todo |
| 17 | docs + release | README, ARCHITECTURE, CHANGELOG, release checklist (no push until the end) | todo |

## Tests per slice

- **meta:** 200 shape (layers have 6 class breaks per city, no L13, scored flags), ETag/304, 503 `NO_LIVE_DATA`, 429.
- **areas:** 200 exact shape; suppressed value is null with status `suppressed` (never 0); 400 malformed id; 404
  unknown id; compare 1–3 ids, 400 for 4 ids / mixed units / duplicates, 404 unknown, `mixed_cities`; 429.
- **search:** area match first; postal code `approximate: true`; < 3 chars 400; > 200 chars 400; max 6;
  geocoder down → `unavailable` with area results; PO box notice; unit stripped; results outside cities dropped;
  cache hit does not call the geocoder twice; query never in logs; 429.
- **nearby:** nearest school/hospital/grocery/park/station match hand-checked fixture points; 3 elementary +
  2 secondary; flood inside / near edge / outside / not_available; airport zone flag; outside cities → covered
  false with schools; outside box 400 `OUT_OF_COVERAGE`; bad numbers 400; 429.
- **reports:** 201 stores row, email not echoed; honeypot 400 `REJECTED` stores nothing; comment > 1000 400;
  bad email 400; unknown area 404; 6th report in window 429.
- **pipeline:** rates per 1,000; 3-year average; within-city percentiles with average rank for ties; winsorized
  quantile breaks; low confidence (< 500 residents, < 10 events); suppressed never 0; < 10 units → not scored;
  every CT belongs to exactly one display area; golden area JSON; idempotency (two runs → identical hash, no new
  version); failed source keeps live data, marks `stale`, alerts; validation stop on ±20% row count; approve and
  rollback; L13 never in tiles.
- **calculator (web unit):** 6 hand-calculated prices × both cities × first-time buyer on/off (AC-08).
- **web:** loading/empty/error/success for panel, compare, search, calculator; e2e flows A–D desktop + 375 px;
  axe; screenshots.

## Risks

- Real source formats drift; every adapter validates with zod and stops that layer, not the run.
- StatCan census downloads were blocked from the build sandbox (403). Toronto neighbourhood values come from the
  City's 2021 profiles; census-tract values need the StatCan profile file loaded on the server (BLOCKERS B-1).
- Public geocoder has no SLA (D-112). Area search keeps working without it.
- WebGL in headless e2e: Chromium uses SwiftShader; the tests use a blank local basemap style.

## Trap list

| Trap | SPEC line |
|---|---|
| Suppressed values are null with `suppressed`, never 0 | §9 E-07, AC-06 |
| `/areas?ids=` max 3; mixed units 400 | §15 API table |
| `/search` min 3 chars, max 6 results, debounce 250 ms in the client | FR-12, §15 |
| `/nearby` 400 outside the coverage box | §15 |
| Report comment ≤ 1,000 chars, honeypot rejected, rate limited | §15, AC-22 |
| Percentiles within each city only; cross-city compare shows raw values | §6, AC-07 |
| Fewer than 10 units in a city → layer not scored there (Mississauga crime) | §6, AC-05 |
| Low confidence: < 500 residents or < 10 events; hatched; excluded from breaks | §6 |
| Winsorize at 1st/99th before class breaks; ties use average rank | §6 |
| Missing inputs renormalize; < half the chosen priorities → "Not enough data" | §6 |
| Flood: no map → "not_available", never "outside"; ≤ 30 m from edge → "near_edge" | §5, AC-17 |
| Toronto neighbourhood ids used as given (not 1–158) | E-05 |
| Mississauga crime only at police-division level, at every zoom | AC-05 |
| L13 never in map colouring, score, filter or URL | AC-14 |
| Every metric has value, unit, year, source | AC-03 |
| Land transfer tax brackets and Toronto MLTT from config with as-of date | FR-14, E-25 |
| Property tax from price labelled "Upper estimate based on price" | E-22 |
| Price < $1 or > $50M rejected | E-23 |
| Unknown URL params ignored with a toast | E-26 |
| Two pipeline runs → identical output; failed run leaves live unchanged | AC-20 |
