# Architecture

## Data model

```mermaid
erDiagram
  data_versions {
    text version PK "vYYYYMMDD[-n]"
    timestamptz built_at
    text status "staged | live | retired (CHECK)"
    text content_hash "sha256 of the build output"
    jsonb census_years
    jsonb meta "layer config, classes, sources, rates, tile urls"
    jsonb report "validation and run summary"
    timestamptz approved_at
  }
  areas {
    text id PK "tor_nbhd_070, mis_area_03, ct_5350012.00, peel_div_11"
    text version FK
    text unit "tor_nbhd | mis_area | ct | peel_div (CHECK)"
    text city "toronto | mississauga (CHECK)"
    text name
    text slug
    text parent_id
    integer population
    geometry geom "MultiPolygon 4326"
    geometry centroid "Point 4326"
    text boundary_version
  }
  area_metrics {
    text version FK
    text area_id
    text metric_id
    double value "null when suppressed/not_available"
    double pct_city "0-100, oriented best=100"
    smallint class "0-4"
    text status "ok | suppressed | low_confidence | not_available | stale"
    text year
    text source_id
  }
  area_breakdowns {
    text version FK
    text area_id
    text breakdown_id
    jsonb items "label, value, count"
    text year
    text source_id
    text status
  }
  pois {
    text version FK
    text id
    text type "school | hospital | health_centre | clinic | grocery | park | library | community_centre | child_care | station | onramp | permit | pharmacy | cafe"
    text name
    text source_id
    jsonb attrs
    geometry geom "Point 4326"
  }
  overlays {
    text version FK
    text id
    text type "flood | flood_unavailable | airport_noise | future_transit | highway | rail"
    text label
    text source_id
    geometry geom
  }
  sources {
    text id PK
    text name
    text publisher
    text url
    text licence
    timestamptz last_fetched
    text checksum
    text status "ok | stale | failed"
  }
  geocode_cache {
    text query_hash PK "sha256(normalized query)"
    jsonb results
    timestamptz fetched_at
  }
  reports {
    uuid id PK
    text area_id
    text metric
    text comment "1-1000 chars (CHECK)"
    text email "nullable"
    timestamptz created_at
    text status "new | digested | closed"
  }
  data_versions ||--o{ areas : "has"
  data_versions ||--o{ area_metrics : "has"
  data_versions ||--o{ area_breakdowns : "has"
  data_versions ||--o{ pois : "has"
  data_versions ||--o{ overlays : "has"
```

Keys: `areas (version, id)`, `area_metrics (version, area_id, metric_id)`, `area_breakdowns (version, area_id,
breakdown_id)`, `pois (version, id)`, `overlays (version, id)` are primary keys. GiST indexes on every geometry.
Only one `data_versions` row may be `live` (partial unique index). Everything spatial is versioned, so going live
or rolling back is a single `UPDATE data_versions` plus the `live` symlink swap; nothing is rewritten.

## Components

```mermaid
flowchart LR
  B[Browser: React + MapLibre] -->|/ and /toronto/slug| W[web: nginx]
  B -->|/tiles/v…/*.pmtiles range requests| W
  B -->|/api/*| W -->|proxy| A[app: Fastify]
  A --> P[(db: Postgres 16 + PostGIS)]
  A -->|addresses only| G[Photon geocoder]
  J[pipeline job: node dist/pipeline/run.js] --> P
  J -->|fetch| S[Government open data, OSM]
  J -->|tiles, pages, sitemap| V[(data volume: v…/ + live symlink)]
  W --> V
```

- `src/` is the API (harness layout: `routes → service → repo`). `pipeline/` is the data pipeline, built into the
  same image (`dist/pipeline/*.js`). `web/` is the React app.
- Request lifecycle: request id → rate limit → zod validation → handler → repo (parameterized SQL) → error handler
  (one error shape, no stack traces).
- The API reads only the `live` version. The pipeline writes only to new versions, so a failed run cannot change
  what users see (AC-20).

## Pipeline

`fetch → validate → normalize → load (staging tables) → transform (SQL) → build (tiles, area JSON, pages) →
publish (staged) → approve (live)`. Each source has an adapter in `pipeline/sources/` that downloads the file,
parses it and validates every row with zod. A source that fails to fetch or validate keeps its last good raw
file; its layers are marked `stale` and an alert is sent (E-09, E-10, AC-12). See README for the job list.
Sources with no reachable file are `missing`: their metric rows become `not_available` rather than 0 (D-127).

## Performance

k6, `load/smoke.js`, run 2026-12-06 against one API process (`tsx`, not the compiled build) on the live real-data
version (373 areas), while a pipeline build was running on the same database:

| Measure | Result | Threshold |
|---|---|---|
| Requests | 5,245 in 45 s (116/s), 50 VUs mixed reads + 300 parallel report writes | |
| Failed requests | 0.00% | < 1% |
| p95, all requests | 107 ms | < 500 ms |
| p95 `GET /meta` (ETag) | 7 ms | < 200 ms |
| p95 `GET /areas/:id` | 44 ms | < 300 ms |
| Max | 499 ms | |

`load/verify.sql` after the run: no orphan reports, no duplicate ids, exactly one live version, no bad comments.
Tiles are static PMTiles served by nginx with range requests, so map panning never touches the API.
Rate limits are per process (in memory), not shared across instances.
