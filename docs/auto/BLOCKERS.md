# Human-only needs

Worked around, blocked or resolved. Format: harness/rules/auto-mode.md.

| Id | Need | Impact now | Worked around how | What unblocks it |
|---|---|---|---|---|
| B-1 | StatCan 2021 census profile at census-tract level | No CT layer at district zoom (11–12.9); generic `census` source missing | Toronto uses the City's neighbourhood profiles; Mississauga uses the City's 2021 census by character area | www12/www150.statcan.gc.ca return 403 from cloud hosts. Download the CT profile CSV on your own machine into `raw/census/manual/` |
| B-2 | Peel Regional Police annual statistics by division | Mississauga Safety layer not available | Toronto crime is live | Enter the yearly numbers in a manual CSV (`raw/peel_crime/manual/`), second-person check (SPEC §10) |
| B-3 | Hospitals, child care, GTFS (TTC/MiWay/GO), Metrolinx, CMHC rents, permits, broadband, heat, tree canopy, flood maps, NEF contours | These layers read "Not available" (D-127), never 0 | Layers stay in the dock, greyed | Each needs a live URL in `config/sources.yaml` (`live:`), or a file in `raw/<source>/manual/` |
| B-4 | Overpass API (OpenStreetMap) | Amenity distances reuse the last good extract | Two mirrors tried, stale fallback | Retry later or self-host Overpass |
| B-5 | `make approve VERSION=...` (SPEC §11) | Approve runs as `docker compose run --rm app node dist/pipeline/run.js approve <v>` | Documented in README | Makefile is a harness file; add the target yourself if you want it |
| B-6 | SMTP, staging/production servers and GitHub secrets (P-1, P-4, P-5) | Alerts print to the console; deploy workflows skip | Console mailer; workflows check for secrets | Set `SMTP_URL`, `ALERT_EMAIL_TO`; add `STAGING_*` / `PROD_*` secrets |
