# Human-only needs

Worked around, blocked or resolved. Format: harness/rules/auto-mode.md.

| Id | Need | Impact now | Worked around how | What unblocks it |
|---|---|---|---|---|
| B-1 | StatCan 2021 census profile at census-tract level | **Resolved in Phase 2** for Peel and Durham tracts (StatCan census profile API, D-133). Toronto still has no tract polygons | Toronto uses the City's neighbourhood profiles | Toronto tract polygons: a 2021 CT boundary file in `raw/tor_ct/manual/` |
| B-2 | Peel Regional Police annual statistics by division | **Partly resolved in Phase 2**: Mississauga and Brampton Safety use Peel's 2021 crime rate by tract (D-134). Durham crime not available | Peel NIT tract data | Yearly division numbers in `raw/peel_crime/manual/`; Durham Regional Police data by area |
| B-3 | Hospitals, child care, GTFS (TTC/MiWay/GO), Metrolinx, CMHC rents, permits, broadband, heat, tree canopy, flood maps, NEF contours | These layers read "Not available" (D-127), never 0 | Layers stay in the dock, greyed | Each needs a live URL in `config/sources.yaml` (`live:`), or a file in `raw/<source>/manual/` |
| B-4 | Overpass API (OpenStreetMap) | Amenity distances reuse the last good extract | Two mirrors tried, stale fallback | Retry later or self-host Overpass |
| B-5 | `make approve VERSION=...` (SPEC §11) | Approve runs as `docker compose run --rm app node dist/pipeline/run.js approve <v>` | Documented in README | Makefile is a harness file; add the target yourself if you want it |
| B-6 | SMTP, staging/production servers and GitHub secrets (P-1, P-4, P-5) | Alerts print to the console; deploy workflows skip | Console mailer; workflows check for secrets | Set `SMTP_URL`, `ALERT_EMAIL_TO`; add `STAGING_*` / `PROD_*` secrets |
| B-7 | York Region and Halton Region census tract polygons (Phase 2 deferred) | Not on the map | None | A 2021 CT boundary file for each region in `raw/yr_ct/manual/` and `raw/hal_ct/manual/` |
| B-8 | Durham property tax rates by municipality | Cost calculator shows no property tax for Durham (D-136) | Message says rates vary | Add the 8 municipal total rates to `config/rates.yaml` |
