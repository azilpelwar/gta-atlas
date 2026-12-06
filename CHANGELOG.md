# Changelog

All notable changes to this project are documented here (Keep a Changelog format).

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
