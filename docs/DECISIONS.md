# Decisions

Every spec ambiguity resolved during the build, and every addition beyond the harness stack table.
Format: context · decision · trade-off. Product decisions D-01…D-12 live in SPEC.md section 14; the numbers here
start at D-101 so the two lists never collide.

Suspicious spec content: none found. `./scripts/spec-scan.sh SPEC.md` returned 6 hits (lines 746, 761, 768, 786,
807, 812); all are product text describing `.env`, `make check`, `.harness/screenshots/` and the harness workflow.
None asks the agent to do anything. Not followed as instructions; read as product requirements.

## D-101 UI layer: yes
- Context: SPEC.md §1 "a free, no-login web map", §7 FR-01…FR-22 and §8 describe screens.
- Decision: the project has a web UI in `web/`; `docs/SCREENS.md` exists.

## D-102 Runtime profile
- `APP_PORT=3000` (§11 "Fastify API on :3000"), `HEALTH_PATH=/health` (§15 "GET /health … Harness standard"),
  `HEALTH_BODY={"status":"ok"}` (harness standard; the spec gives no body), `WEB_PORT=8080` (§11 "published on :8080"),
  `BOOT_TIMEOUT=180` (spec states none).

## D-103 SPEC.md file name
- Context: the spec arrived as `Product spec.md`; §15 says "This spec becomes the project's SPEC.md".
- Decision: renamed to `SPEC.md`, content unchanged.

## D-104 Additions beyond the harness stack (all from SPEC.md §15 "Addition, logged")
| Dependency | Why |
|---|---|
| PostGIS (`postgis/postgis:16-3.4-alpine` image) | spatial joins, nearest-neighbour, area-in-flood-plain, `ST_AsMVT` tiles |
| `maplibre-gl`, `pmtiles` (web) | map rendering and reading the PMTiles archive over HTTP range requests |
| `h3-js` | H3 resolution-8 hexes for Toronto crime and collisions |
| `csv-parse`, `exceljs` | CSV sources; Toronto neighbourhood profile and Ontario school XLSX |
| `shapefile`, `adm-zip` | zipped shapefile sources, read in pure JS |
| `geotiff` | Landsat surface temperature rasters for heat exposure, read in pure JS |
| `yaml` | `config/*.yaml` |
| `nodemailer` | pipeline alerts and the daily report digest over SMTP (console adapter when SMTP is unset) |

## D-105 Tiles are built in PostGIS, not tippecanoe; no GDAL in the image
- Context: §10/§15 name tippecanoe and GDAL. Both are native tools that add ~400 MB to the `app` image and are
  not deterministic across versions, which makes AC-20 ("running each job twice produces identical output") hard.
- Decision: vector tiles are generated with PostGIS `ST_AsMVT`/`ST_AsMVTGeom` per tile and written into a
  PMTiles v3 archive by a small in-repo writer (`pipeline/build/pmtiles-writer.ts`). Shapefiles, GeoTIFFs and
  XLSX are parsed with pure-JS libraries (D-104). The tile schema in §15 (layers, zoom ranges, properties) is kept.
- Trade-off: tippecanoe's smarter feature dropping is lost; at Toronto + Mississauga scale (< 2,000 polygons)
  per-tile clipping and `ST_SimplifyPreserveTopology` per zoom are enough. Tippecanoe can be added later without
  changing the web app, because the PMTiles format and layer names stay the same.

## D-106 Area IDs
- `tor_nbhd_NNN` (City's 3-digit code, kept as given: E-05), `mis_area_<slug>` (slug of the area name, e.g.
  `mis_area_port-credit`, so IDs stay stable when the City's file is re-ordered; amended during the build), `ct_NNNNNNN.NN` (StatCan CTUID), `peel_div_NN`. Hexes are tile features only
  and have no area record. `GET /areas/:id` validates the pattern (400) before looking it up (404).

## D-107 Area record additions
- Context: §4 schema has `value, unit, pct_city, year, source, status`; FR-10 needs the city median, FR-06 the class.
- Decision: each metric also carries `city_median`, `class` (0–4 or null) and `label`. The record also has
  `slug`, `centroid`, `bbox`, `version`, `breakdowns` (People panel lists) and `low_confidence_reason`.
  Fields from §4 keep their exact names.

## D-108 `/meta` carries the area index, layer config, rates and tile URLs
- Context: the web app needs slug → id for `/toronto/{slug}`, a list for "View as table" and the no-WebGL
  fallback (E-28), the calculator rates (FR-14 "versioned config file"), and the live tile URL.
- Decision: `GET /meta` returns them; it changes only when a version goes live and is served with an ETag.

## D-109 Coverage box for `/nearby` and `/search`
- `/nearby` returns 400 `OUT_OF_COVERAGE` outside the GTA box (lat 43.40–44.10, lng −80.10…−78.90).
  Inside the box but outside Toronto and Mississauga it returns 200 with `covered: false`, `area: null` and the
  province-wide facts (nearest schools), which is what E-02 needs.

## D-110 Report honeypot and limits
- Context: AC-22 "the form rejects the honeypot and over-limit submissions"; §15 "comment up to 1,000 chars".
- Decision: a filled `website` field returns 400 `REJECTED` and stores nothing. Rate limit 5 reports per IP per
  10 minutes (`REPORT_RATE_LIMIT_MAX`, `REPORT_RATE_LIMIT_WINDOW`), returning 429 `RATE_LIMITED`. Reports older
  than 12 months are deleted by the daily digest job (§16 Security).

## D-111 Rate limits
- Global 300/min per IP; `/search` 60/min; `/reports` as D-110. All are env vars (`RATE_LIMIT_MAX`,
  `SEARCH_RATE_LIMIT_MAX`, …) so tests and `/redteam` can lower them.

## D-112 Geocoder
- Context: D-05 "hosted free tier"; open item "confirm the public geocoder's usage policy allows search-as-you-type".
  The public Nominatim policy forbids autocomplete; Photon (komoot) is built for it.
- Decision: `GEOCODER=photon` (default URL `https://photon.komoot.io/api`) with a bounding box and a 3-character
  minimum; `GEOCODER=nominatim` and `GEOCODER=none` are also supported. Results are cached in `geocode_cache`
  by a SHA-256 of the normalized query (no IP, no raw query logged). Tests use `GEOCODER=fixture`.
- Trade-off: Photon's public instance has no SLA; if it is down, area-name search still works (E-20).

## D-113 Data versions and the live pointer
- Version ids are `vYYYYMMDD` (a second build on the same day gets `vYYYYMMDD-2`). A build whose content hash
  equals the live version's is reported as "no change" and creates no version (AC-20).
- Files go to `DATA_DIR/v…/` (tiles, area JSON, area pages, sitemap). Approving a version updates
  `data_versions` and atomically swaps the `DATA_DIR/live` symlink that nginx serves; the API reads the live row.
  The last 5 version folders are kept.

## D-114 Fresh clone seeds fixture data
- Context: AC-21 "the site works with fixture data" after `docker compose up` alone.
- Decision: when no version is live and `SEED_ON_START=true` (compose default), `app` runs the pipeline in
  fixture mode in the background after it starts listening, and auto-approves the result. Health answers at once.

## D-115 Area pages are pre-rendered by the pipeline and hydrated by the SPA
- The pipeline writes `/toronto/{slug}/index.html` and `/mississauga/{slug}/index.html` with the area's title,
  meta description, Open Graph tags and the panel content as HTML, plus `sitemap.xml`. Each page loads the SPA
  from stable entry names (`/assets/app.js`, `/assets/app.css`), which then opens the map on that area.

## D-116 Mississauga area unit (D-02 fallback in use)
- Context: D-02 "Character areas, if their boundaries are downloadable; otherwise named tract groups".
- Decision: the pipeline supports both. `config/mississauga-areas.yaml` maps each census tract to exactly one
  named area (E-04). Until the City's character area file is confirmed and loaded, the tract groups in that file
  are used. See docs/auto/BLOCKERS.md.

## D-117 Map screen layout exception
- §15 "the map screen is full-bleed rather than inside AppShell". The map uses kit components for panels, dock,
  dialogs and compare. Content pages (Sources, Methodology, About, Privacy, Disclaimer, area list fallback) use
  `AppShell` + `PageShell` as normal.

## D-118 Choropleth colour ramps
- §15 "Map colour ramps … defined in the project's copy of src/design/tokens.ts". Ramps are 5-step sequential,
  colour-blind safe (single-hue blue for most layers, a cool-to-warm ramp for heat only, no red/green pairs), with
  light and dark versions. Data colour is not decoration and does not count against the one-accent rule.

## D-119 My match is computed in the browser from tile percentiles
- §15. Each display-unit feature has `p_l01`… (0–100, oriented so 100 is best). The browser builds a MapLibre
  expression for the weighted mean, renormalizing over the inputs present (§6 Missing data). Layers with fewer
  than 10 units in a city carry no percentile in that city, so they drop out (§6 Too few units).

## D-120 Distances
- All distances are straight-line metres computed with PostGIS geography (`ST_Distance(geog, geog)`), as §5 says.
  Area values use the population-weighted centroid where the census gives it, else `ST_PointOnSurface`.

## D-121 Census 2021 → 2026
- Each census topic in `config/census.yaml` names its year and source file. A topic switches to 2026 only when
  every area in both cities has it (§10). The monthly `release-watch` job compares StatCan's release list with the
  topics and builds a staged version when one lands; `auto_publish: false` keeps the approval step.

## D-122 Static area table and school board lookups
- Context: FR-07 "View as table" and E-21 (no WebGL) need every area's value for the current layer without one API
  call per area.
- Decision: the pipeline writes `tiles/<version>/table.json` (id, name, city, unit, slug, population, and per layer
  the value, percentile and status) next to the tiles; `/meta` links it as `tiles.table`. It is static and
  immutable per version, served by nginx. School board "find your school" links: TDSB and TCDSB point at their
  address lookups; DPCDSB, PDSB, Viamonde and MonAvenir point at the board home pages until a stable lookup URL is
  confirmed.
- Trade-off: one extra ~30 KB download for the table view; the API stays small.

## D-123 JavaScript budget vs the spec's stack
- Context: §12 says "JS under 300 KB gzipped", and §15 names React and MapLibre. MapLibre alone is about 276 KB
  gzipped and react-dom about 110 KB, so both targets cannot hold at once.
- Decision: the map page is a lazy chunk. The entry bundle (`app.js`: React, router, query, content pages) is
  about 140 KB gzipped; the map chunk (MapLibre, pmtiles, map UI) about 325 KB, and its download starts before
  `/meta` returns on map routes. Total first load stays under 1.5 MB (E-29).
- Trade-off: the 300 KB target is met for the app's own code, not for the map library. Self-hosting a smaller map
  renderer would break §15.

## D-124 Live source formats as found on 2026-12-06
- TPS KSI collisions now ship lower-case columns, with `road_user` (pedestrian, cyclist, …) replacing `INVTYPE`.
  `config/sources.yaml` and the fixture follow the new schema.
- Ontario school data is published as XLSX only, in English and French copies. The CKAN discovery picks the newest
  English table, the CSV reader also reads the first sheet of an XLSX, and the period shown (e.g. 2024-2025) is
  taken from the file name.
- Mississauga park boundaries are layer 1 of the `Park_Boundary` service, name field `PARK_DESC`. Toronto parks
  use the City's Green Spaces GeoJSON.
- Toronto neighbourhood census values come from the City's 2021 profile workbook, mapped row by row in
  `config/toronto-profile.yaml`. Values the workbook does not publish per neighbourhood (2016 population, land
  area, the share spending 30%+ on shelter) show "not available" in Toronto until a StatCan download is possible.

## D-125 Overpass mirrors
- `OVERPASS_URL` takes a comma-separated list; the default tries overpass-api.de, then the maps.mail.ru mirror.
  Both are public, rate-limited services; the monthly refresh makes one query.

## D-126 Web container security headers
- nginx sends a Content-Security-Policy that allows scripts from the site plus the SHA-256 of the one inline theme
  script (computed at image build; the area pages carry a byte-identical copy), styles from the site and inline
  (MapLibre sets element styles), workers from `blob:` (MapLibre), and the basemap origin (`BASEMAP_ORIGIN`,
  default OpenFreeMap) for tiles, glyphs and sprites. Also `nosniff`, `X-Frame-Options: DENY`,
  `frame-ancestors 'none'` and a strict referrer policy. An unknown `/toronto/<slug>` returns the app's not-found
  view with a real 404 status.

## D-127 Metrics from a source that failed to load are "not available", not 0
**Context.** In a live build some sources have no reachable URL (StatCan 403, no published endpoint yet). Distance
and share metrics computed against an empty table come out as 0 (for example "0% in a flood plain", "0 childcare
centres within 1 km"), which reads as a fact.
**Decision.** After metrics are built, every `area_metrics` row whose `source_id` has status `missing` in this
build is set to `value = NULL, status = 'not_available'` (`blankMissingSourceMetrics`, run before scoring and class
breaks). The check is per row, so census metrics built from `tor_profiles` or `mis_census` stay when the generic
`census` source is missing. Stale sources (last good file used) keep their values and are marked `stale` as before.
**Trade-off.** A layer stays in the dock with every area greyed until its source is wired in, instead of being hidden.

## D-128 Mississauga census from the City's 2021 Census ArcGIS service
**Context.** StatCan's census profile download returns 403 from the build environment, so Mississauga areas had no
population and every Mississauga metric was low confidence.
**Decision.** New source `mis_census` (format `arcgis_census`): the City of Mississauga `2021_Census_ESRI`
FeatureServer, rows `Geog_Cat = 'Neighbourhood' AND GEN = 'All'`, matched to Character Areas by name after
`misAreaName()` expands the boundary file's abbreviations (CC, EA, SPA, MN, CN, NHD, DT). `census_keys` maps each
census key to a column, a sum (`A + B`) or a ratio (`A / B * 100`).
**Trade-off.** Employment areas, corporate centres, Ninth Line (added to Mississauga in 2024) and Dixie-Dundas have
no row in that table, so they stay without census values. There is no household median after-tax income column, so
`income_median` stays not available in Mississauga.

## D-129 Density uses the boundary's area when the profile has no land area
**Context.** The live Toronto and Mississauga profiles have population but no land-area row, so density (a dock
layer) was not available everywhere.
**Decision.** When an area has `pop_total` but no `land_area_km2`, the build uses `ST_Area(geom::geography)` of the
area's own boundary in km².
**Trade-off.** Boundary area includes parks, ravines and any water inside the polygon, so density reads a little
lower than StatCan's land-area figure, most visibly for waterfront areas.

## D-130 Compare levels: neighbourhoods across cities, census tracts with census tracts
**Context.** SPEC.md §15 says compare returns 400 for "mixed units", and E-17 says a Toronto area may be compared
with a Mississauga area (raw values, cross-city banner). Toronto neighbourhoods and Mississauga character areas are
different unit ids but the same level on the map.
**Decision.** `tor_nbhd` and `mis_area` are one compare level; `ct` is another; mixing levels is the 400. Mixed
cities return `mixed_cities: true`. The UI starts a new comparison when a different level is added.
**Trade-off.** Character areas are larger than Toronto neighbourhoods on average, so counts compare unevenly; the
per-resident measures and the banner carry that.

## D-131 Client IP for rate limits: only known proxies may set X-Forwarded-For
**Context.** The red team found that `TRUST_PROXY=true` plus nginx appending to `X-Forwarded-For` let any client
send `X-Forwarded-For: <anything>` and get a fresh report and search quota on every request (SPEC.md E-31 relies on
the per-IP limit).
**Decision.** nginx overwrites `X-Forwarded-For` with `$remote_addr`. The API trusts the header only from
`TRUST_PROXY` peers (`loopback,uniquelocal` in compose, i.e. the web container on the private network);
`TRUST_PROXY=true` is refused at startup. The API port is published on 127.0.0.1 only. A reverse proxy in front of
the web container is declared with `REAL_IP_FROM` (nginx `set_real_ip_from`), so visitors keep their own buckets.
**Trade-off.** A process on the server itself can still reach 127.0.0.1:3000 with a forged header (Docker's port
proxy makes it look like a private address). That needs shell access to the server, at which point limits are moot.
