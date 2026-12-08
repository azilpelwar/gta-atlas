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
  address lookups; DDSB and DCDSB (Durham, added with D-178) point at their "find my school" pages; DPCDSB, PDSB,
  Viamonde and MonAvenir point at the board home pages until a stable lookup URL is confirmed.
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

## D-132 Phase 2 cities use census tracts as their areas (`ct_area`)
**Context.** Brampton and Durham Region publish no neighbourhood boundaries with census data (docs/specs/PHASE-2.md §3.1).
**Decision.** A new unit `ct_area` (ids `ct_area_<CTUID>`) is the main area of Brampton and Durham: shown at every
zoom, searchable, with area pages at `/brampton/{slug}` and `/durham/{slug}`, ranked within its city, and compared
with neighbourhoods and character areas (compare level `area`). Names join the municipality (Durham only), the
community within 4 km if different, the Brampton secondary plan, and the tract number:
"Oshawa · Taunton · tract 0016.08", "Springdale · tract 0576.93". Migration `003_phase2_cities.sql` widens the
`areas.unit` and `areas.city` checks.
**Trade-off.** Tract names are less familiar than neighbourhood names; the tract number keeps them unique.

## D-133 Census by tract from the StatCan census profile API
**Context.** www12/www150 return 403 and the geography services time out from the build environment (B-1).
`api.statcan.gc.ca/census-recensement/profile/sdmx` answers.
**Decision.** Source `statcan_ct` (format `statcan_sdmx`) fetches characteristics in batches of 8 for all tracts of the
Toronto (535) and Oshawa (532) CMAs, ~1.5–3 minutes per build. Node's fetch sends `accept-language: *`, which this API
answers with HTTP 500; the fetcher sends `accept-language: en`. Empty `OBS_VALUE` is stored as suppressed, never 0.
**Trade-off.** One more remote dependency at build time; on failure the last good file is used (stale, E-09).

## D-134 Peel safety by census tract
**Context.** Mississauga crime was police-division only in Phase 1 (2 units, not scored). The Region of Peel's
Neighbourhood Information Tool publishes a 2021 crime rate per person for each Peel census tract.
**Decision.** `peel_crime_ct` feeds L01 for Brampton tracts and Mississauga tracts (rate × 1000 per 1,000 residents)
and Mississauga character areas (population-weighted mean of the tracts whose interior point falls inside).
The caveat says it is not directly comparable with Toronto Police data. Durham crime is Not available.
**Trade-off.** 2021 only, one year; Peel does not publish the counts behind the rate.

## D-135 Parks outside Toronto and Mississauga come from OpenStreetMap
**Context.** The first live Phase 2 build gave every Brampton and Durham area 0 ha of parks: only the two cities'
park files were used once any city file loaded.
**Decision.** City park polygons are used inside the cities whose file loaded; OpenStreetMap parks everywhere else.
Those metric rows name `osm` as their source.
**Trade-off.** OpenStreetMap park mapping is less complete than a city inventory.

## D-136 No single property tax rate for Durham Region
**Context.** Durham's total residential rate differs by lower-tier municipality (8 rates).
**Decision.** Brampton uses the 2026 Peel rate (1.253381%, Peel's published table). Durham shows no estimate and says
the rate varies by municipality. `rates.yaml` `property_tax.brampton` and `.durham` are optional.
**Trade-off.** Durham users get no property tax estimate until per-municipality rates are added.

## D-137 Which development applications are "active"
**Context.** The City of Toronto file has 26,700 applications back to 2008, mostly closed (docs/specs/PHASE-2.md §3.4).
**Decision.** Active = status is not `Closed` or `Refused`, and submitted in the last 5 years: about 4,900 rows, which
are about 1,800 applications (one point per application number; several rows share one). X/Y are NAD27 / MTM zone 10 (EPSG:2019, checked against City Hall at
100 Queen St W) and are transformed in PostGIS. Staff contact columns in the file are never read. The overlay is
Toronto only; `dev_apps_1km` is Not available elsewhere and `/nearby` returns `null` outside Toronto.
**Trade-off.** Some old appeals that are still technically open drop out after 5 years.

## D-138 French through `?lang=fr`, one language per page load
**Context.** SPEC.md §3 asks for French; docs/specs/PHASE-2.md P2-6.
**Decision.** `web/src/strings.fr.json` mirrors the English file (a test checks keys and `{placeholders}`).
`config/layers.fr.yaml` holds layer, overlay, chip, metric and breakdown labels; `/meta` returns them under
`i18n.fr` (the spec draft said `layers[].fr`; one block keeps `/meta` smaller and lets the loader refuse a half
translation). The language comes from `?lang=`, then `localStorage`, else English. The EN/FR switch reloads the
page with the same URL state, so module-level formats (`fr-CA`: `450 000 $`, `12,5 %`) agree. Share links keep
`lang=fr`. Pre-rendered area pages and source names stay English.
**Trade-off.** Switching language reloads the page.

## D-139 OpenStreetMap distances only inside the OSM file's extent
**Context.** The Overpass box was widened east and north for Durham, but Overpass was down during the build, so
the last good file (Toronto and Peel box) was reused and Durham's east got distances to points tens of km away.
**Decision.** Rows from `osm` for areas whose centre is outside the loaded OSM file's extent become Not available.
They fill in on the first build with a fresh OSM file (the 04:52 build on 2026-12-06 fetched the wider box, so
Durham is covered in v20261206-12).
**Trade-off.** None beyond the temporary gap.

## D-140 CSV line endings are normalised before parsing
**Context.** The City of Toronto datastore dump ends its header with CRLF and every other row with LF; csv-parse takes
the record delimiter from the first line and read the file as one row.
**Decision.** `readCsv` converts CRLF and CR to LF first. A test covers the mixed file.
**Trade-off.** A CR inside a quoted field becomes LF.

## D-141 Mississauga character areas take missing census values from their tracts
**Context.** The City of Mississauga's census file has no income, and 18 character areas (mostly employment lands)
have no rows at all, so Income read "No data" for all of Mississauga in Phase 1. Phase 2 loads StatCan values for
Mississauga's 147 tracts.
**Decision.** Where a character-area census metric is Not available, it is filled from the tracts whose interior
point falls inside the area: counts are summed, everything else is a population-weighted mean of the tract values.
The row names `statcan_ct`. Values the City publishes are never replaced. Income is now available for 41 of 57 areas.
**Trade-off.** A weighted mean of tract medians approximates the area median; a tract whose interior point falls
in an employment area is counted wholly there.

## D-142 People panel breakdowns read from the live census files
**Context.** Six People panel sections (occupations, industries, education, household income, dwelling age,
languages) and the 30%+ shelter share for Toronto read "Not available" on live data in every city: only the
fixtures carried those keys. Visible minority groups were Toronto only.
**Decision.** Map them in all three census sources: rows of the Toronto workbook (`config/toronto-profile.yaml`),
columns of Mississauga's file, and characteristic ids of the StatCan profile API (from its `CL_CHARACTERISTIC`
codelist). Shelter share becomes a ratio of counts (`shelter_30_hh / shelter_cost_hh`), which all three publish.
The StatCan download keeps only Toronto and Oshawa CMA tracts, so the raw file stays small with ~220 characteristics.
**Trade-off.** Toronto lists every language; StatCan tracts list the 60 languages most spoken in the GTA, so a rare
language can be missing from a Brampton or Durham top 8.

## D-143 Mississauga breakdowns the City's file lacks come from tracts
**Context.** The City of Mississauga file has income groups for persons (not households), education for ages 15+
(not 25–64) and no English or French mother-tongue column.
**Decision.** For a character area missing a breakdown, the counts of its tracts (same rule as D-141) are summed
and the breakdown names `statcan_ct`. The City's own columns are used for visible minority, occupations,
industries, dwelling age, shelter and rent.
**Trade-off.** Tract boundaries don't follow character areas exactly (D-141).

## D-144 Breakdown shares use the whole population when it is published
**Context.** Visible minority and language lists were shares of the listed items, so "South Asian 40%" meant 40%
of visible minority residents in Toronto, not of all residents, while the panel said "% of residents".
**Decision.** A breakdown may name a `total` census key (all residents in private households); shares are of that.
Visible minority, languages at home and mother tongue have one.
**Trade-off.** Lists no longer add up to 100%, which is correct for top-N lists.

## D-145 Rents layer shows census median rent paid
**Context.** The Rents layer was CMHC purpose-built rent by rental zone, which has no open download (B-3), so the
layer was greyed out everywhere on live data.
**Decision.** The layer shows the 2021 census median monthly shelter cost of renter households (rent plus
utilities, all rentals including condos and basements) per area, in all four cities. CMHC average rent stays as a
panel metric (`rent_avg`) for when its source is added.
**Trade-off.** 2021 rents paid by sitting tenants are lower than today's asking rents; the caveat says so.

## D-146 Toronto crime by type
**Context.** Toronto Police MCI incidents carry a category that was loaded but not used.
**Decision.** Five panel metrics per Toronto neighbourhood: assaults, break and enters, auto thefts, robberies and
thefts over $5,000, each per 1,000 residents a year over the same years as Safety. Not a map layer and not scored.
Toronto only: Peel and Durham publish no category by area.
**Trade-off.** None.

## D-147 Areas without tract centres take tracts by overlap
**Context.** Nine populated Mississauga character areas contain no census tract's interior point, so tract fills
(breakdowns, Peel crime) left them empty.
**Decision.** An area with no child tracts and no interior points takes every Mississauga tract that overlaps it by
more than 1,000 m², weighted by the share of the tract's area inside it.
**Trade-off.** Overlap shares assume people are spread evenly over a tract.

## D-148 Child care is Toronto-only; hospitals come from the provincial health services file
**Context.** The Ontario licensed child care file has neither coordinates nor spaces. Toronto publishes both.
Hospitals had no live source.
**Decision.** Child care uses the City of Toronto file (`covers: [toronto]`); other cities show "Not available" for
the child care metrics. Hospitals come from the Ministry of Health service locations (MOHSERLO, LIO), service type
Hospital; community health centres, family health teams and nurse-practitioner clinics from the same file are
added as health centres. Flood plains: TRCA's published flood line polygons and CVC's regulatory flood plain areas;
coverage is Ontario's conservation authority boundaries, where only TRCA and CVC count as mapped, so CLOCA,
Ganaraska, Lake Simcoe and other areas show "Flood map not available here" (AC-17).
**Trade-off.** Child care for Mississauga, Brampton and Durham waits for a source with locations; TRCA's layer is
described by TRCA as a generalized representation of the regulatory flood plain.

## D-149 Building permits per city
**Context.** Toronto permit rows carry only an address point id (GEO_ID); Mississauga's layer has coordinates but
2,000 rows per page.
**Decision.** Toronto active and cleared permits are joined to the City's Address Points (GEO_ID =
ADDRESS_POINT_ID); Mississauga's layer is read page by page. Only permits that create homes are kept. Each area is
measured against its own city's permits, a permit in both Toronto files counts once, and Brampton and Durham show
"Not available".
**Trade-off.** Permits whose address point is retired drop out (a few percent).

## D-150 Transit stations and frequent stops from GTFS
**Context.** L13 transit had no live source.
**Decision.** TTC, MiWay, GO, Brampton Transit and Durham Region Transit GTFS feeds. A stop's mode is the highest of
the routes serving it (subway, LRT, GO rail, Transitway, streetcar, bus); MiWay Transitway stations are the stops
named "<name> Station … Platform" (GO bays excluded). Frequent = 8 or more departures between 07:00 and 09:00 on the
first Tuesday the feed runs, all routes together. Only rapid stations and frequent stops are kept.
**Trade-off.** Combining routes makes a stop on two 30-minute routes count as frequent; a single-route headway test
would need per-route counts.

## D-151 Internet availability per dissemination block
**Context.** ISED publishes availability per pseudo-household point (about a million points in the GTA box).
**Decision.** The pipeline joins ISED's 2021 pseudo-household points to the current speeds file and sums them per
dissemination block: share of dwellings where 50/10 Mbps is available (wired or wireless), at the dwelling-weighted
centre. The area metric is dwelling-weighted. The address panel names the best tier available nearby; ISED does not
publish technology or exact speeds in this file.
**Trade-off.** Each refresh downloads about 400 MB; the build needs about 4 GB of memory.

## D-152 Rounded census zeros
**Context.** Statistics Canada randomly rounds counts to multiples of 5, so a published 0 can be 1 to 4.
**Decision.** Sources marked `rounded: true` (the census files) show a 0 as "0 or near 0" with a note (E-08).
**Trade-off.** None.

## D-153 Download retries and the fetch report
**Context.** A local live build lost three sources in one run: the StatCan census API ("fetch failed"), the GTFS
feeds ("terminated") and OpenStreetMap (Overpass 502/504). Plain file downloads already retried 3 times, but these
three used their own download code with one try each, and Node's fetch hid the real cause behind those two words.
**Decision.** Every live request goes through `withRetry` (pipeline/retry.ts): 3 tries, waits of 2 s then 4 s
(`PIPELINE_RETRY_ATTEMPTS`, `PIPELINE_RETRY_BASE_MS`). The StatCan API is retried per request and each GTFS feed on
its own; Overpass retries rounds over all mirrors 30 s then 60 s apart (`PIPELINE_OVERPASS_RETRY_BASE_MS`). A 4xx is
not retried (the URL or API changed; waiting cannot fix it). Each try is recorded with its real cause and a failure
kind, and every live build writes `raw/_reports/fetch-<time>.md` (+ `.json`, `latest.md`) listing each failed
source with its cause, what it means, what to do, and every try. `pipeline/run.js report` prints the latest one.
The alert email names the report.
**Trade-off.** A source that is truly down now costs a few extra minutes per run (most for Overpass). The report sits
under `raw/`, not the served data folder, because it names hosts and raw errors.

## D-154 MapLibre GL JS 6
**Context.** maplibre-gl 6 is ESM only, has no default export, and needs its worker URL set when bundled. It also
slices vector tiles past their maxzoom instead of overscaling them, which changes `queryRenderedFeatures` results.
**Decision.** `MapView.tsx` uses a namespace import and calls `setWorkerUrl` with the worker module Vite emits.
The worker is emitted as `.js` so nginx serves it with a JavaScript MIME type (CSP already allows `worker-src 'self'`).
The map sets `zoomLevelsToOverscale: undefined` to keep v5 overscaling, so hover and click hits are unchanged.
**Trade-off.** WebGL2 is now required; browsers without it get the list fallback (E-28), as before for no WebGL.

## D-155 Tailwind CSS 4
**Context.** Tailwind 4 replaces the `tailwindcss` PostCSS plugin and `@tailwind` directives, uses native cascade
layers, and changes a few defaults (button cursor, `outline-none`).
**Decision.** PostCSS uses `@tailwindcss/postcss` (autoprefixer removed: Tailwind 4 prefixes itself). `index.css`
imports `tailwindcss` before `tokens.css`, so the layer order is theme, base, components, utilities, and keeps the
v3 JS config (design-system preset + forms plugin) through `@config`. `focus:outline-none` became
`focus:outline-hidden`, plain `rounded` became `rounded-sm` (same values), and buttons keep `cursor: pointer`.
The generated class set matches the v3 build.
**Trade-off.** Tailwind 4 needs Safari 16.4+, Chrome 111+ and Firefox 128+; SPEC.md asks for the last two
versions of each, which meet that.

## D-156 Sources once per panel section, not on every value
**Context.** The panel repeated the source and year under every metric, which made it hard to read (owner feedback,
2026-12-06). AC-03 asks that every value can be traced to its source.
**Decision.** Metric rows show the value, the position bar and the city median only. Each section header has an
info button ("Sources for Safety") that opens a list of that section's sources with their data years; the panel
footer links to the full Sources page. The data stays in the API (`metrics.*.source`, `year`) unchanged.
**Trade-off.** Tracing one value takes one click instead of zero. Every source is still one click from the value.

## D-157 One colour family per layer group
**Context.** Every layer used the same blue ramp, so switching layers gave no visual cue, and blue is also the
selection and accent colour.
**Decision.** One sequential single-hue ramp per group (safety reds, schools purples, transit teal, people
red-purple, housing oranges, amenities greens, environment browns), each with light and dark variants and monotonic
lightness, and a purple-orange diverging ramp for score-vs-average layers. None is blue: blue stays for chrome,
the selection outline and the accent. `web/src/design/tokens.test.ts` checks monotonic luminance, distinct hues and
"not blue". The design system's "no purple/teal/orange" rule is about UI chrome; map data ramps are chart colours.
**Trade-off.** More colours on screen than the one-accent rule allows for chrome; each map shows one ramp at a time.

## D-158 Human names for census tracts, Toronto districts
**Context.** Brampton, Durham and sub-neighbourhood tracts showed names like "Census tract 5350012.00".
**Decision.** Every build names tracts: an OSM `place` (suburb, neighbourhood, quarter, village, hamlet) inside the
tract, else the parent area or community name, with a compass qualifier ("Bramalea North", "inner/outer") or
", tract N" to keep names unique. The code moves to `tract` and is shown as secondary text. Toronto neighbourhoods
get a `district` from the City's former municipality boundaries (`tor_districts`), so "Etobicoke" is searchable and
shown in labels; "Toronto" becomes "Old Toronto". Migration 004 adds `areas.district` and `areas.tract`.
**Trade-off.** OSM place names are volunteer data; a wrong or missing place falls back to the parent name.

## D-159 Ontario child care outside Toronto, geocoded
**Context.** Child care came from Toronto's dataset only. Ontario's licensed child care list covers every city but
has addresses and postal codes, not coordinates.
**Decision.** New source `on_childcare` (`geocode_xlsx`): the newest English file from data.ontario.ca, Active
licences in the listed Peel and Durham municipalities, geocoded with Photon (address, then postal code), with
hits and misses cached in `raw/on_childcare/geocode-cache.json` and a 1.1 s delay between requests
(`PIPELINE_GEOCODE_DELAY_MS`). It feeds `childcare_count_1km` outside Toronto. `childcare_spaces_per_100` stays
Toronto-only for now: the geocoded rows carry no capacity, so the spaces measure would not match Toronto's.
**Trade-off.** The first live build takes about 20 minutes to geocode; later builds only geocode new addresses.

## D-160 Development applications per city
**Context.** `dev_apps_1km` and the overlay were Toronto-only.
**Decision.** Mississauga active site plan applications and Brampton development applications and site plans
(last 5 years, not closed; planner and applicant fields are never requested) are added as sources whose `covers`
lists the city. The metric is computed per city from the sources that cover it, and is not_available (null) for
a city with none (Durham).
**Trade-off.** Mississauga's full development application list needs an API token, so only site plans are used.

## D-161 Quality gate on every build
**Context.** Gaps were found by looking at the map. The owner asked that new downloads cannot silently bring them back.
**Decision.** `pipeline/quality.ts` runs after metrics on every build: any area name that looks like a code
(a bare number, "Census tract 123", "Area 4", a 7-digit tract code) is an alert, and for live builds each city and metric's coverage is compared
with the live version; a drop over `PIPELINE_MAX_COVERAGE_DROP` (10 points) holds the version from auto-approve
and alerts. The report has `quality: { raw_names, coverage_regressions, hold }`.
**Trade-off.** A real drop in a publisher's data also holds the build until a human approves it.

## D-162 Desktop polish: dock labels, panel figures, mobile top bar
**Context.** Owner request (2026-12-06): long English and French layer names were truncated to one line, panel
values were one undifferentiated medium-weight string, and secondary text used mixed styles.
**Decision.** Dock cards are 132 × 72 px; names wrap to two lines (`line-clamp-2`, `hyphens: auto`, full name in
the tooltip and accessible name), icons do not shrink, and the mini ramp is pinned to the card bottom so all
ramps align. Metric values render the figure in 16 px medium tabular numerals and the unit in 13 px regular muted
text (`fmtValueParts`, which joins back to exactly `fmtValue`); "3-yr" uses a non-breaking hyphen. Median,
position, data years, sources and tract code share one style (`META`: 12 px, tabular, muted). Fixed a mobile bug
found while checking: `hidden` on `Button` lost to its own `inline-flex`, pushing the menu off screen at 390 px;
Set priorities and Share are now icon-only below `md`, language and theme sit in the menu as designed.
**Trade-off.** The dock is 12 px wider per card, so one fewer card fits at 1440 px without scrolling.

## D-171 Search privacy in the web container's logs
**Context.** An external review found that the API never logged search queries (pino `req` serializer, D-112) but
nginx in the `web` container used the default `combined` access log, which records `$request` with the query
string: every `GET /api/search?q=<address>` and every search pin's `GET /api/nearby?lat=&lng=` landed in
`docker compose logs web`. nginx error-log lines for proxied requests (upstream down, timeout) also quote the full
request line. The red-team log scan (docs/REDTEAM.md) only read `docker compose logs app`, so it missed this.
**Decision.** nginx logs with its own `atlas_private` format: client address, time, method, the path with the query
string cut off, status, bytes, request time and `$request_id`. No referer, no user agent, no other header. The
`/api/` location logs only `crit` errors (nginx cannot strip the query from error lines); API failures stay visible
as 502/504 in the access log and in the API log. nginx sends its request id to the API as `X-Request-ID`, so one id
appears in both logs. The API's error serializer keeps type, code, status, message and stack only: pg errors carry
`detail`/`where`/`parameters` and fetch errors carry URLs, which could hold a query.
**Trade-off.** Upstream connection errors under `/api/` no longer appear in nginx's error log (the access log shows
them by status). A reverse proxy in front of the stack (TLS terminator, CDN) is outside the repo and has its own
access log: the operator must configure it the same way (README, Operations).

## D-172 Spec-check gate before a live version is published
**Context.** `npm run spec-check` existed but was a manual step (docs/SPEC-CHECK.md "before approve"). Neither
`run.js approve` nor the scheduled `build --approve` ran it, so a monthly build in which a source silently returned
nothing could replace a complete live version.
**Decision.** `approve` (manual, and automatic after a build) runs the spec check against the exact candidate
version when it came from a live-mode build. Each gap must match an entry in `config/spec-check.yaml` `accepted:`
(metric or overlay id, cities, and a `D-nnn`/`B-n`/`AC-nn` reference); any other gap blocks the publication, the last
good version stays live, the build ends `blocked` (exit 1, alert email) and the version stays staged. The verdict is
written to `<data>/<version>/spec-check.md` and `data_versions.report.gate`. `run.js check <version>` runs the gate
without publishing. Fixture builds skip the gate (they cover two cities on purpose), and `rollback` skips it (it
restores a version that was approved before). The accepted list starts with the 19 gaps of v20261206-18, each tied
to D-145, D-148, D-149 or B-3; a test keeps every reference present in the docs.
**Trade-off.** A new gap needs a recorded decision or blocker before the data can go live, even when the owner
would accept it; that is the point. The image now carries `web/src/lib/sections.ts`, which the check reads.

## D-173 Availability in /meta; missing airport contours are not a zero
**Context.** Empty overlays (future transit, airport noise) toggled on and drew nothing, and a layer with no values
in a city showed only "No data", whether the city has no public source or the source failed in this build. The noise
index averaged "0% in an airport noise zone" when no contours were loaded, treating missing coverage as a measured
zero.
**Decision.** `/meta` carries `layers[].availability[city]` (`ok`, `partial`, `no_source`, `not_loaded`,
`not_offered`, from the build's values and each source's `covers`) and `overlays[].rows`. The legend explains an
empty city from it; an overlay with 0 rows shows "No data in this build" and does not toggle. When no airport
contours are loaded, `nef_share` is not available and the noise index averages the highway and rail parts only.
Flood keeps its existing rule: areas without a flood map are "not available" and hatched, never 0 (AC-17).
**Trade-off.** Versions built before this have no availability fields; the UI keeps its old wording for them.

## D-174 Nearby permits follow the recent-construction rules
**Context.** The Homes panel's "Larger building permits nearby" list took the five largest permits within 1 km from
any year and any city's file, with Toronto active and cleared permits listed twice. Next to "Major building permits
within 1 km (5 years)", it could show a 2015 tower beside a count that excluded it, or Mississauga permits in a
Brampton panel.
**Decision.** The list uses the metric's rules: permits issued in the period in `major_permits_1km.year`, from the
area's own city's files (the pipeline tags each permit with its file's city), each permit number once, largest first,
and none when the city has no permit source. The heading names the period ("Largest home permits within 1 km, issued
2021–2025") and a note says major permits are those with 10 or more new homes. A fixture pair (an old 900-home
permit and an in-period 2-home permit) guards it.
**Trade-off.** Versions built before this have no city tag on permits, so their lists still take any city's permits
within 1 km (the period and duplicate rules apply).

## D-175 Ethnic or cultural origins in every city
**Context.** SPEC.md §5 lists "top ethnic or cultural origins" in the People panel for every area, but only the
Toronto workbook was mapped, so Mississauga, Brampton and Durham panels (and Toronto census tracts) showed visible
minority groups and no origins. `config/spec-check.yaml` had scoped the item to Toronto with no spec line saying so.
**Decision.** Map origins in the other two census sources. Mississauga character areas read the City file's `EO`
total and its 20 origin columns (`EO_*`, the origins most reported in Mississauga). Census tracts (Brampton, Durham,
Toronto and Mississauga tracts) read StatCan characteristic 1684 and the 100 origins (of 250, ids 1685–1934) that are
in the top 10 of at least one Toronto or Oshawa CMA tract, checked against the full 2021 tract download, so each
tract's top 10 is exact. Shares are of all residents in private households; people can report several origins, so
the unit says so and a list can add up to more than 100%. The Toronto-only scope is removed from the spec check.
**Trade-off.** 13 more StatCan requests per live build. A Mississauga character area's top 10 comes from the City's
20 columns, so an origin outside Mississauga's top 20 cannot appear there. Origin labels are StatCan's own (they
include responses such as "Hindu", "Sikh" or "Jewish", which StatCan counts as ethnic or cultural origins).
## D-176 Zoomed-out district tier, ranked across the GTA
**Context.** SPEC.md §4 zoom rules only go finer (neighbourhoods → census tracts at `ct_from` 11, Toronto crime →
hex at `hex_from` 13), and Brampton and Durham show census tracts at every zoom (D-132). At the opening view this
reads as hundreds of small shapes, and the zoom switch is invisible. Ankur asked for a zoom-based breakup and chose
(2026-12-06) to colour a new zoomed-out tier ranked on one GTA-wide scale.
**Decision.** Below `zoom.district_until` (10, `config/layers.yaml`) the map draws about 16 districts: Toronto's 6
former municipalities, Durham's municipalities, and Mississauga and Brampton as whole cities (until ward boundaries
are loaded). A district's value is the population-weighted mean of its main areas' values (`ok`, `stale` and
`low_confidence` only); its class breaks (`layers[].district_classes` in `/meta`) and percentiles are computed across
all districts, an exception to "rank within each city" that the legend states ("Districts, ranked across the GTA").
Districts are tile-only (`district` layer in `areas.pmtiles`, z8–10): no area record, no panel; clicking one zooms
in. Layers with no district values (CMHC rent zones, police divisions) keep their own unit at every zoom. A level
chip at the top says what is shown and what zooming in shows next. The tile writer's bounds are now the data extent
instead of a fixed Toronto/Mississauga box, which also fixes missing Durham and north Brampton tiles at street zoom.
**Trade-off.** A population-weighted mean of neighbourhood medians is an approximation of a district median. GTA-wide
ranking at the district tier and per-city ranking below it can colour the same place differently; the legend says
which applies.

## D-177 Map UI: progressive disclosure
**Context.** Ankur found the map page too dense: every layer card, every overlay chip, a full legend and footer links
were on screen at once, and the area panel opened every section.
**Decision.** No feature removed; each is one step away. The dock is a row of topic tabs (the panel's sections, with
My match first) and only the chosen topic's layer cards. Overlays sit behind one "Overlays (n)" button. The legend
shows the ramp, low and high values and the scope line; "Details" opens per-city breaks, keys, caveat, table and
sources. Footer links stay in the menu only. The area panel keeps one fixed section order; the active layer's section
(for My match, the chosen priorities' sections) and the sections of overlays that are on open, the others fold to
their title and one headline figure. Costs opens with a Homes layer or when no layer is set.
**Trade-off.** One more click to reach overlays, legend details and folded sections.

## D-178 Moved source pages
**Context.** Several `page:` links in `config/sources.yaml` had moved (Toronto Police portal now redirects to
data.tps.ca, Peel Police restructured its site, CVC's geohub shows a default server page) or pointed at generic
portals.
**Decision.** Each `page:` now points at the current official dataset page (Toronto open data for TPS datasets, the
Mississauga, Brampton, TRCA and CVC ArcGIS Hub item pages, Peel Police's reports and crime-statistics pages, the
Pearson and Billy Bishop noise pages). Download URLs the pipeline fetches were not changed. Durham board lookups were
added (D-122).
**Trade-off.** Hub item URLs change if an agency republishes a dataset under a new item id; the weekly fetch report
does not check `page:` links.


## D-180 Private schools from Ontario's lists; fees by link, not by number
**Context.** The Schools layer and the address panel showed publicly funded schools only. Ankur asked for private
schools too, with fee ranges where available. The project uses official government data only.
**Decision.** New source `on_private_schools` (POI type `private_school`): Ontario's Private School Location List
(XLSX, with latitude and longitude, refreshed quarterly) joined by School Number to the Private school contact
information table (website, OSSD credits). Only sites inside the GTA box are kept; online-only schools (the coordinate
is an office) and summer-only schools are left out. A site's id is School Number + postal code + street number, so a
school with several campuses keeps each one. Websites are kept only as plain http(s) addresses (no credentials,
ports, emails or IPs), and the UI checks the scheme again before making a link. On the map, private schools are
hollow rings on the Schools layer with a "Private school" hover label; the `/nearby` response gains
`private_schools` (up to 3 within 3 km) and the panel lists them under their own heading with no EQAO line. Private
schools never enter the EQAO average (that metric reads `type = 'school'` only). CKAN discovery now also treats
`…_fr84.csv` as French, because this package names its French CSV that way.
**Fees.** No government source publishes private school tuition or fees (checked data.ontario.ca: the location list,
the contact list and "Public and private schools in Ontario", which is under review and has no fee field). The only
figures are each school's own website or survey averages (Cardus), which are not per school. Ankur chose (2026-12-06)
to link each school's website for fees rather than scrape fee numbers.
**Trade-off.** Ontario's list is what schools declare in their Notice of Intention; the Ministry does not inspect or
endorse private elementary schools, and the panel says so only implicitly ("no EQAO results"). Some schools list no
website, and some websites will move: the link says "Website for fees" and "No website listed" when there is none.

## D-181 Production deploy: pull-based on a shared server, straight from main
**Context.** Atlas runs on Ankur's Hetzner server beside other containers behind Nginx Proxy Manager. Port 3000 is
taken there, and Ankur asked for new commits on `main` to deploy themselves. SPEC.md §16 CI/CD 3–4 describes a staging
deploy on merge and a manual SSH promotion to production. It is not known whether the server's firewall lets GitHub
runners in over SSH.
**Decision.** `main` deploys straight to production, pulled by the server: a systemd timer runs
`deploy/atlas-deploy.sh` every 5 minutes. The script reads main's newest commit with a read-only deploy key, waits
until `images.yml` has pushed that commit's images, then pulls them, starts them with `--wait`, checks `/api/health`
through the web container, and rolls back to the previous commit if the deploy is not healthy. `rollback` and `pin`
replace the manual promotion, and `deploy.yml` is not used on this server. `docker-compose.prod.yml` removes every host
port and joins the web container to NPM's network as `atlas-web`; `.env` sets `COMPOSE_FILE`, so cron lines and
manual commands use the same stack. NPM's access log is turned off for the host (D-171), and Portainer CE runs on the
server's loopback only. Watchtower was not used because it is no longer maintained.
**Trade-off.** Up to 5 minutes plus the image build between merge and live, and no staging step: a merge to main is a
production release, so `main` needs branch protection. GitHub holds no server credentials. The server holds a
read-only deploy key and a `read:packages` token. Images are pulled by SHA tag, not by digest.
Pipeline jobs run on the same server (Ankur's choice over streaming the ISED loader or building on his Mac), on the
condition that they never break his other containers or take the server down. They run at night in a separate
`pipeline` compose service capped at 4 GB RAM + 7 GB swap (an 8 GB swapfile, `vm.swappiness=10`), one CPU,
`oom_score_adj` 1000, `nice`/`ionice` idle, serialised by `flock`, from `deploy/atlas.cron`. A killed build leaves the
live version untouched, because builds are staged and approved. Cost: the full monthly build is slow while its heap
is partly in swap.

## D-182 Named child care centres and schools: on the map and in the area panel
**Context.** Ankur asked to see the individual child care centres when the Child care layer is on, and the names of
schools on the Schools layer. The pipeline already stored every centre and school with its name and location (`pois`,
types `child_care`, `school`, `private_school`), and the points tiles already carried `name`; the map drew unnamed dots
from zoom 12 and the area record held only counts.
**Decision.** No pipeline or migration change. Map: every point of the active layer names itself in a tooltip on hover,
and on tap for touch screens ("Name · Child care centre", "Name · Private school", "Name · Publicly funded school");
from zoom 14 a symbol layer writes the names beside the points in the basemap's own font (skipped when the basemap has
no glyphs; permits are never labelled). Public schools stay filled dots and private schools hollow rings (D-180).
API: `GET /areas/:id` gains `nearby_child_care` (up to 10 centres within 1 km of the area centre, the set that
`childcare_count_1km` counts, closest first, with licensed spaces where Toronto publishes them) and `nearby_schools`
(up to 12 public and private schools inside the area or within 1 km of its centre, closest first, with board and EQAO
for public schools and the website for private ones). Panel: both lists sit in the Schools section, five rows then
"Show all"; the active layer's list comes first, and the same dot or ring marks each school.
**Trade-off.** Distances are from the area centre, not from an address (the address pin still gives its own nearest
schools). The lists are capped, so a dense area shows "The 10 closest of N" for child care. Map labels can collide at
zoom 14 in dense areas; MapLibre drops overlapping labels, and the tooltip still names every point. While the pointer is on a point, the area
hover outline gives way to the point's tooltip. Permit tooltips say "Building permit" without the permit number.

## D-183 Details for every map point: short on hover, full on click
**Context.** After D-182 Ankur asked for the same on every point layer (groceries, hospitals, transit and the rest):
a detail on hover and more on click, where the source has it. Tiles carry only id, type, name, level and EQAO.
**Decision.** Hover adds what the tile already has: the kind ("Subway station"), and for schools the level and EQAO.
A click (or tap) on a point, or on a development application, opens a details card on the map instead of selecting
the area under it; Escape or the close button closes it, and switching layers closes it. The card reads a new
`GET /places/:id`, which serves only the map's point types and only whitelisted attributes under stable keys that the
client labels in English or French (grade results, licensed spaces, hospital type, permit units, application status,
...). OpenStreetMap places (groceries, libraries, community centres) now keep address, opening hours, website,
operator and wheelchair access from their OSM tags; phone numbers and e-mails are not stored. Websites are kept only
as plain http(s) URLs, in the pipeline, the API and the browser.
**Trade-off.** One small request per click (cached 5 minutes). OSM details are only as complete as OSM: many shops
have no hours. A clicked point is not highlighted on the map. To select the area under a point, click beside it.
Parks are areas, not points, so they have no card yet.

## D-184 Places already loaded join the map: pharmacies, clinics, cafés, parks
**Context.** Ankur asked to show the places the pipeline already loads but the map did not draw, with the same hover
and click details (D-183), and no new sources.
**Decision.** Hospitals layer: Ministry of Health community health centres and OpenStreetMap clinics as smaller dots
beside the hospitals. Everyday amenities layer (it counts these places): grocery stores, pharmacies, and cafés and
restaurants; cafés only from zoom 14, as smaller dots and without name labels, because there are hundreds. Parks
layer: one dot per park at a point inside it, named with its size in hectares. Each has a card through
`GET /places/:id`; cafés also show their type (café, restaurant, fast food) and cuisine from OSM. Tiles gain `ha`
(parks) and `sub` for cafés and health centres. No migration.
**Trade-off.** A park's dot sits at one interior point, not the whole shape, so a large park shows one dot. Schools,
transit and parks inside the amenities count are not repeated on that layer, which has its own layers for them.

## D-185 Deploy by hand after a merge, plus one daily check
**Context.** D-181 polled main every 5 minutes. Ankur expects pushes to be rare once the project is done and asked
for a push-triggered or daily check instead, plus a manual way to deploy.
**Decision.** The systemd timer runs once a day at 05:00 server time (after the night-time data jobs, `Persistent`
so a missed run happens at boot). `atlas-deploy now` deploys main's newest commit at once, waiting up to 20 minutes
for `images.yml` to finish its images; it refuses while a pin is set and retries a commit that failed before. A
push-triggered webhook was offered as the alternative and not chosen by default: it would add a listener reachable
from the internet for little gain when merges are rare.
**Trade-off.** A merge nobody deploys by hand goes live up to a day later. The 5-minute poll cost almost nothing (one
small `git fetch`), so this is about predictability, not load.

## D-186 Images for amd64 and arm64, a moving `main` tag; production never builds
**Context.** Ankur's Hetzner server is arm64. `images.yml` published amd64-only images, so `docker compose pull`
found no arm64 manifest, and compose then tried to build from source, which the server's file-only install cannot do.
Ankur also did not want to edit `ATLAS_TAG` for every release.
**Decision.** `images.yml` publishes each image for `linux/amd64` and `linux/arm64` (QEMU + buildx, one manifest
list per tag). The Dockerfiles' build stages run on the CI machine's own platform (`--platform=$BUILDPLATFORM`): the
compiled JS, the Vite build and the production `node_modules` (no native modules) are the same on both, so only the
short final stages run under emulation. Builds of main are tagged with the commit SHA and also move a `main` tag;
`deploy/env.production.example` defaults `ATLAS_TAG=main`, so a hand update is `docker compose pull && docker compose
up -d`. SHA tags stay for pinning and rollback. `docker-compose.prod.yml` removes `build:` from `app` and `web` and
sets `pull_policy: missing`, so production only ever runs published images.
**Trade-off.** Image builds take somewhat longer (two platforms). With `ATLAS_TAG=main` the server's `.env` no longer
says which commit is live (`docker compose images` or the image label does). A future production dependency with a
native build would need its deps stage moved back to the target platform; the Dockerfile says so.

## D-187 Own multi-arch PostGIS image for production
**Context.** After D-186 the app and web images ran on the arm64 server, but `db` failed: `postgis/postgis:16-3.4`
is published for amd64 only. A maintainer's multi-arch mirror (`imresamu/postgis`) was considered; Ankur preferred
official sources.
**Decision.** `docker/db/Dockerfile` builds `FROM postgres:16-bookworm` (official image) and installs
`postgresql-16-postgis-3` from the PGDG apt repository that image already configures. `images.yml` builds it for
amd64 and arm64 as `gta-atlas-db` (SHA tag, plus `main` on main). `docker-compose.prod.yml` runs
`gta-atlas-db:${DB_TAG:-main}`. Migrations create the extension, so no init script is needed. Dev, CI and tests keep
`postgis/postgis:16-3.4`.
**Trade-off.** PGDG ships the current PostGIS 3.x (3.5 or newer), not 3.4 as in dev; PostGIS 3 minor versions are
compatible for the functions used here. A base-image or PostGIS update arrives with the next main build; after one,
`ALTER EXTENSION postgis UPDATE;` brings an existing database's extension to the new library version.

## D-188 Server without a checkout; nightly image check; repo-tracked cron
**Context.** Ankur deployed by copying files to `/root/gta-atlas` (where his other apps live), with no git checkout
and no deploy key, and `ATLAS_TAG=main` (D-186). He wants updates to happen by themselves with a light check that
skips when nothing is new, and every cron or script change to live in the repo, not only on the server.
**Decision.** `deploy/update.sh` records the image each Atlas container runs, runs `docker compose pull` (registry
check; layers only when a tag moved), and exits with "no new version; skipped" when nothing changed. Otherwise it
restarts with `--wait`, checks `/api/health` through the web container, and on failure re-tags the previous images
and restarts again. `deploy/atlas.cron` runs it at 05:00 under the pipeline lock, uses `/root/gta-atlas`, and backs up
weekly (Sunday 02:30, kept 28 days; the disk has about 13 GB free). It is a marked block that
`deploy/install-cron.sh` replaces in root's crontab, also removing the earlier unmarked lines, so reinstalling is
safe. `deploy/push.sh` (run on the Mac) copies the compose files, scripts and cron to the server. The git-based
`atlas-deploy` script and its systemd timer (D-181, D-185) are removed.
**Trade-off.** A merge goes live by 05:00 the next day unless `update.sh` is run by hand. A broken `main` is retried
each night until fixed (each time rolled back). Repo changes to the server's files need `deploy/push.sh`; nothing
copies them automatically.

## D-189 Launch polish: About credit and data date, map page meta tags
**Context.** Change request before the public launch: drop the York/Halton "will follow" line from About, show when
the data was last updated, credit the author with a link to zilpelwar.com (About and footer), and give the map page
server-rendered title, description and Open Graph tags with a preview image.
**Decision.** About reads the live version from `GET /meta` and shows its `built_at` as "Data updated <date>"
(Toronto time, `Intl` long date in the page language). `built_at` is the live version's own timestamp, the same date
Methodology shows; the version goes live only after approval, so the date always belongs to the approved, live data.
No API change. The credit sits on About, in the content-page footer and at the bottom of the map menu (the map
page has no footer). The map page is a static SPA shell served by nginx, so the tags go into `web/index.html`; they
are in the HTML nginx sends, before any JavaScript runs. URLs are absolute to `https://atlas.zilpelwar.com`, the same
default the pipeline uses for the area pages' tags. `web/public/og.png` (1200×630, design-system colours, abstract
hex mosaic, no real data) fixes the area pages' `og:image`, which pointed at a file that did not exist. A
`<noscript>` block gives non-JS visitors and crawlers a heading, the description and the sitemap link.
**Trade-off.** The map page's tags are the same for every URL (shared links with `?a=` get the generic preview;
area pages have their own). The tags are English only, since the language is chosen in the browser. A self-hosted
copy on another domain must edit the absolute URLs in `web/index.html`.

