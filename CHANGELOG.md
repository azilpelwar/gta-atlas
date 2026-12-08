# Changelog

All notable changes to this project are documented here (Keep a Changelog format).

## [Unreleased]

### Changed
- Launch polish (D-189): About drops the York/Halton "will follow" line, shows "Data updated <date>" from the live
  data version and credits "Made by Ankur Zilpelwar" (link to zilpelwar.com), in English and French; the
  content-page footer and the map menu carry the same credit. The map page's HTML now has a title, description,
  canonical URL, Open Graph and Twitter card tags and a no-JavaScript summary; new preview image `/og.png`, also
  used by the area pages. No migration, no endpoint change.
- Deploy (D-188): the server runs from copied files in `/root/gta-atlas` (no checkout). `deploy/update.sh` (cron
  05:00) pulls the `main` images, skips when unchanged, restarts and health-checks otherwise, rolling back on failure.
  `deploy/atlas.cron` uses `/root/gta-atlas`, backs up weekly (kept 28 days) and is installed by the idempotent
  `deploy/install-cron.sh`; `deploy/push.sh` copies the server's files from a checkout. Removed `atlas-deploy` and
  its systemd timer.
- Production database image (D-187): our own `gta-atlas-db`, official `postgres:16` plus PostGIS 3 from PGDG,
  published for amd64 and arm64 (the official `postgis/postgis` is amd64-only); pin with `DB_TAG`.
- Images (D-186): `app` and `web` are published for linux/amd64 and linux/arm64 (the production server is
  arm64), and main builds also move a `main` tag, the server's default `ATLAS_TAG`. The production compose override
  never builds from source.
- Deploy (D-185): the server checks main once a day at 05:00 instead of every 5 minutes; `atlas-deploy now`
  deploys the newest main build at once, waiting for its images. No code, migration or endpoint change.

### Added
- Places already loaded join the map (D-184): community health centres and clinics on the Hospitals layer, grocery
  stores, pharmacies and cafés/restaurants (zoom 14+) on Everyday amenities, and parks (with size) on Parks, each with
  hover text and a details card. `GET /places/:id` serves these types too; tiles gain `ha`. No migration.
- Details for every map point (D-183): hover adds the kind (and level and EQAO for schools); a click opens a details
  card with what the source publishes (grade results, licensed spaces, hospital type, permit units, application
  status, OSM address, hours and website). New endpoint `GET /places/:id` (additive). The OSM loader keeps address,
  opening hours, website, operator and wheelchair tags (no migration; the next data build fills them).
- Named child care centres and schools (D-182): on the Child care and Schools layers each point names itself on hover
  or tap, and names are drawn beside the points from zoom 14. `GET /areas/:id` gains `nearby_child_care` (up to 10
  within 1 km of the centre) and `nearby_schools` (up to 12 public and private schools in or near the area); additive,
  no migration, no pipeline change. The area panel's Schools section lists both by name.
- Production deploy for a shared server (D-181, docs/DEPLOY.md): `docker-compose.prod.yml` (no host ports, joins the
  Nginx Proxy Manager network as `atlas-web`, database password from `.env`), `deploy/atlas-deploy.sh` with a systemd
  timer that deploys new `main` builds from GHCR, health-checks them and rolls back, and
  `deploy/env.production.example`; a capped `pipeline` service (4 GB RAM + swap, 1 CPU, OOM-first) and
  `deploy/atlas.cron` so night-time data builds never starve the server's other containers. No code, migration or
  endpoint change.
- Private schools (D-180): Ontario's Private School Location List joined to its contact list (`on_private_schools`,
  POI type `private_school`, all four cities). The Schools layer draws them as hollow rings with a "Private school"
  hover label. `GET /nearby` gains `private_schools` (up to 3 within 3 km: level, program, OSSD credits, website);
  additive, no migration. Ontario publishes no fees, so the panel links each school's website for fees.
- Ethnic or cultural origins in the People panel for Mississauga, Brampton, Durham and every census tract, not
  only Toronto neighbourhoods (D-175): Mississauga City census columns `EO_*` and 100 StatCan tract origins. No
  migration, no endpoint change; the `ethnic_origins` breakdown unit now says people can report more than one.
- Zoomed-out district view (D-176): below zoom 10 the map shows about 16 districts (Toronto's former
  municipalities, Durham's municipalities, Mississauga, Brampton), coloured on one GTA-wide scale. New tile layer
  `district`, new `/meta` fields `layers[].district_classes` and `zoom.district_until` (additive). No migration.
- Simpler map page (D-177): topic tabs over the layer cards, an Overlays menu, a compact legend with Details, a
  level chip ("Showing districts · zoom in for neighbourhoods"). The area panel opens the active layer's section and
  folds the others to one line, in a fixed order.
- Data outside Toronto: Ontario licensed child care for Mississauga, Brampton and Durham, geocoded and cached
  (`on_childcare`, D-159); Mississauga site plan and Brampton development applications for `dev_apps_1km` and the
  overlay (D-160); Toronto former-municipality districts (`tor_districts`).
- Area records and `areas_index` have `district` and `tract` (migration `004_area_labels.sql`, additive). Search
  matches districts ("Etobicoke") and tract codes, and sublabels name the district (D-158).
- Build quality gate (`pipeline/quality.ts`): code-like area names and per-city coverage drops are alerted, and a
  drop holds the version from auto-approve (`PIPELINE_MAX_COVERAGE_DROP`, default 0.1) (D-161).
- New env vars for the pipeline: `PIPELINE_GEOCODE_DELAY_MS` (1100); child care geocoding uses `GEOCODER_URL`.
- Publication gate (D-172): `approve`, by hand or from `build --approve`, runs the spec check on the exact candidate
  of a live build; a gap not accepted in `config/spec-check.yaml` by a decision or blocker id keeps the last good
  version live (build status `blocked`, exit 1, alert email, report in `<data>/<version>/spec-check.md`).
  New job `run.js check <version>`. No migration; `data_versions.report.gate` holds the verdict.
- `/meta` availability (D-173, additive): `layers[].availability[city]` and `overlays[].rows`. The legend explains why
  a city has no colours, and an overlay with no data says "No data in this build" instead of drawing nothing.
- Fetch report: every live build writes `raw/_reports/fetch-<time>.md` (and `.json`, plus `latest.md`) saying why
  each source failed, with the real cause of every try, the failure kind and what to do; `pipeline/run.js report`
  prints it and the alert email names it (D-153).

### Fixed
- Ontario child care outside Toronto (`on_childcare`) loads again. data.ontario.ca dropped "English" from its monthly
  resource names ("October 2026"), so the CKAN lookup found no file. `ckan_match` now accepts both forms.
- Tiles now cover the data's full extent: Durham and north Brampton had no tiles at street zoom (D-176).
- Moved source pages updated in `config/sources.yaml`; Durham school board lookups added (D-178).
- Search privacy (D-171): the web container's nginx access log no longer records query strings (searched addresses,
  search-pin coordinates); `/api/` error-log lines are limited to `crit`; nginx passes its request id to the API.
  The API's error log keeps type, code, message and stack only. The red-team log probe now reads `app` and `web`.
- Brampton and Durham area pages (`/brampton/{slug}`, `/durham/{slug}`) are served as pre-rendered HTML with the
  same headers as Toronto and Mississauga; unknown slugs return a real 404 (they returned the app shell with 200).
- Homes panel permit list (D-174): same period, city and permit-number rules as the recent-construction metrics,
  heading names the period, and the major-permit count says "10+ new homes". `nearby_permits` is now documented.
- Noise index: with no airport contours loaded, "0% in an airport noise zone" is no longer averaged in as a measured
  zero (D-173).

### Changed
- Census tracts have human names (OSM place or parent name plus a compass qualifier); the code is secondary (D-158).
- Panel: one sources button per section instead of a source and year on every value (D-156); figures in medium
  tabular numerals with regular-weight units, one style for median, years and sources (D-162).
- Map colours: one ramp per layer group, diverging for score vs average, none blue (D-157). `meta.layers[].ramp`
  values changed (`safety`, `schools`, ...).
- Layer dock: names wrap to two lines, ramps aligned (D-162).
- `childcare_spaces_per_100` is not_available outside Toronto instead of being computed from Toronto-only data.
- Live downloads that had a single try now retry with exponential backoff: the StatCan census API (per request), GTFS
  feeds (per feed, and the error names the feed), Overpass (rounds over the mirrors, 30 s then 60 s apart), ArcGIS
  pages, joined point files and ISED broadband. A 4xx is not retried. New env vars `PIPELINE_RETRY_ATTEMPTS` (3),
  `PIPELINE_RETRY_BASE_MS` (2000) and `PIPELINE_OVERPASS_RETRY_BASE_MS` (30000). No API, migration or data format change.
- Web dependencies: maplibre-gl 5 → 6 (D-154) and Tailwind CSS 3 → 4 (D-155). No API or behaviour change;
  WebGL2 is now required for the map (browsers without it get the list view).

### Fixed
- Mobile top bar (390 px): the menu button was pushed off screen (D-162).


## [0.2.1] - 2026-12-06

Phase 2.1: fills panel sections and layers from data the pipeline already downloads.

### Added
- People panel on live data in all four cities: occupations, industries, education (25–64), household income
  groups, dwelling age, languages at home and mother tongue (D-142, D-143).
- Visible minority groups for Mississauga, Brampton and Durham (D-142).
- Toronto crime by type in the Safety panel: assaults, break and enters, auto thefts, robberies, thefts over $5,000 (D-146).
- `rent_median` metric (census median rent paid) in every city.
- Live sources for layers that had none: hospitals and health centres (Ontario Ministry of Health), Toronto child
  care, flood plains (TRCA, CVC) with conservation authority coverage, building permits (Toronto active and cleared,
  Mississauga), transit stations and frequent stops (TTC, MiWay, GO, Brampton Transit, Durham Region Transit GTFS)
  and internet availability (ISED National Broadband Data) (D-147 to D-151).
- `npm run spec-check`: compares what the config promises with the built data, per city (docs/SPEC-CHECK.md), and
  docs/SPEC-AUDIT.md: every SPEC.md requirement with its delivery status.
- Address panel: the border note links to the neighbouring area (E-01).
- A census 0 shows as "0 or near 0 (rounded by source)" (E-08, D-152). `/meta` sources have a `rounded` field.

### Changed
- Rents layer shows census median rent paid per area in all four cities instead of CMHC zones (D-145).
- `shelter_30_pct` is computed from household counts; Toronto neighbourhoods now have it (D-142).
- Visible minority and language shares are of all residents, not of the listed groups (D-144).
- The StatCan census download keeps only GTA tracts.
- The row-count guard compares against the last good file parsed with today's config, so a config that reads more
  rows is not mistaken for a broken download.
- Permit metrics are measured per city; cities without a permit file show "Not available" instead of 0.
- Internet share is weighted by dwellings.

## [0.2.0] - 2026-12-06

Phase 2 (CR-1, docs/specs/PHASE-2.md): Brampton, Durham Region, Peel safety, development applications, French.

### Added
- Brampton (122 census tracts) and Durham Region (143) on the map, ranked within their own city, searchable, with
  area pages at `/brampton/{slug}` and `/durham/{slug}`. Tracts are named after the municipality, community and
  secondary plan they sit in (D-132).
- Census by tract from the Statistics Canada census profile API (D-133).
- Safety for Mississauga and Brampton from the Region of Peel's 2021 crime rate by census tract (D-134).
- Development applications overlay (active City of Toronto applications, about 1,800 points with type, address and status
  on hover), `dev_apps_1km` in the panel and `/nearby` (D-137).
- French: every UI string, layer and metric label; EN/FR switch in the header, menu and footer; `?lang=fr` in share
  links; `<html lang>` follows; `fr-CA` number and money formats (D-138).
- Brampton property tax rate (2026 Peel table); Durham shows that rates vary by municipality (D-136).
- Migration `003_phase2_cities.sql` (widens the `areas.unit` and `areas.city` checks; no data change).

### Changed (additive for API clients)
- `city` gains `brampton` and `durham`; `unit` gains `ct_area`; area ids gain `ct_area_NNNNNNN.NN`.
- `/meta` gains `cities[]` and `i18n.fr`; per-city objects (`units`, `classes`, `scored`) have all four cities.
- `/nearby` coverage box widened to lat 43.40–44.50, lng −80.10…−78.60; response gains `dev_apps_1km`.
- OpenStreetMap query box widened for Durham; OSM distances are Not available outside the loaded file's extent (D-139).
- Parks outside Toronto and Mississauga come from OpenStreetMap (D-135).

### Fixed
- CSV files whose header ends in CRLF and rows in LF were read as one row (D-140).

## [0.1.0] - 2026-12-06

Phase 1: Toronto and Mississauga.

### Added
- Map with 24 layers, a priorities match score ranked within each city, overlays (future transit, airport noise,
  highways and rail, flood risk), area panel, compare (up to 3, across cities with raw values), address search with
  nearby schools and services, cost calculator, report a problem, share links, light and dark themes, phone layout.
- Pre-rendered area pages (`/toronto/{slug}`, `/mississauga/{slug}`), sitemap, All areas table, Sources,
  Methodology, About, Privacy, Disclaimer, Accessibility pages.
- API: `GET /health`, `/meta`, `/areas/:id`, `/areas?ids=`, `/search`, `/nearby`, `POST /reports`.
- Data pipeline with versioned builds, staged → approve → rollback, stale fallback, alerts, daily report digest.
- Live sources: Toronto boundaries and 2021 profiles, Mississauga character areas and 2021 census (ArcGIS), TPS MCI
  and KSI, Ontario schools, Toronto and Mississauga parks, OpenStreetMap.
- Migrations `001_init.sql` and `002_data_model.sql` applied on startup; GitHub Actions for checks, images, deploy and weekly scans; host cron file.

### Security
- Strict CSP with a script hash, helmet headers, per-IP rate limits that cannot be reset with a forged
  `X-Forwarded-For` (D-131), API published on loopback only, search queries and report emails never logged.
