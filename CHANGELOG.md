# Changelog

All notable changes to this project are documented here (Keep a Changelog format).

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
