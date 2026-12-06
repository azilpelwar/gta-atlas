# GTA Atlas: Phase 2 spec

**Status:** v1, 2026-12-06. Written by the build agent from SPEC.md §3 "Scope by phase" (Phase 2 column) at the
owner's request, after checking which data sources are actually reachable today. Phase 1 (SPEC.md) stays the
source of truth for everything this file does not change.

## 1. Goal

Grow GTA Atlas from two cities to the next GTA municipalities that have complete, open, government data, fill the
biggest Phase 1 data gap (Mississauga safety), and make the site usable in French. Same product, same rules:
no accounts, no scores on protected characteristics, government or openly licensed data only, ranked within each
city.

## 2. Scope

| Item | Phase 2 (this spec) | Why / source |
|---|---|---|
| P2-1 Census API | Census values for any census tract come from Statistics Canada's census profile API (SDMX, `api.statcan.gc.ca/census-recensement/profile/sdmx`), 2021 Census, one request per characteristic for all tracts | StatCan's download pages block cloud hosts (403); the API answers. Statistics Canada Open Licence |
| P2-2 Brampton | New city. Areas are 2021 census tracts, named by the Brampton Official Plan secondary plan they sit in ("Fletcher's Meadow · tract 0577.12") | Tract polygons: Region of Peel Neighbourhood Information Tool 2021 (Statistics Canada Open Licence). Names: City of Brampton Official Plan Schedule G |
| P2-3 Durham Region | New city-level unit "Durham Region" (Pickering, Ajax, Whitby, Oshawa, Clarington, Scugog, Uxbridge, Brock). Areas are 2021 census tracts, named by municipality and nearest Durham community ("Whitby · Brooklin · tract 0102.03") | Tract polygons and communities: Region of Durham open data |
| P2-4 Peel safety by tract | Safety layer for Mississauga and Brampton from the Peel crime rate by census tract | Phase 2 row "Peel by census tract" in SPEC.md §3. Region of Peel NIT 2021 `CrimeRate` |
| P2-5 Development applications | Overlay "Development applications" (points) and a panel line "N active development applications within 1 km" for Toronto | City of Toronto Development Applications (Open Government Licence – Toronto) |
| P2-6 French | Every UI string in French, a language switch (EN / FR) in the header and menu, `?lang=fr` in share links, `<html lang>` follows. Layer names, legends and caveats in French. Data values and source names stay as published | SPEC.md §3 "French language"; strings file already exists |

### Deferred (not in Phase 2)

| Item | Reason |
|---|---|
| York Region | No 2021 census tract polygons reachable from the build environment (StatCan geography services time out). Supported through a manual drop-in once the file is placed in `raw/yr_ct/manual/` |
| Halton Region | Same as York |
| TRREB prices on the map | Needs TRREB's permission (SPEC.md §3) |
| Future-climate flood and heat | No open source with projections at neighbourhood scale |
| School catchment polygons | Boards have not published them |
| 2026 Census | Statistics Canada releases from February 2027; the pipeline already swaps topics by config |
| Zoning | Each city publishes zoning in a different format; development applications cover "what is changing" first |

## 3. Behaviour

### 3.1 Cities and units

- New city ids: `brampton`, `durham`. City labels: "Brampton", "Durham Region".
- New area unit `ct_area`: a census tract used as the main area unit of a city that has no official neighbourhood
  boundaries. Ids `ct_area_<CTUID>` (e.g. `ct_area_5350577.12`). Each has `name` (secondary plan or community plus
  tract), `municipality` (Durham only) and `ctuid`.
- Toronto keeps neighbourhoods and Mississauga keeps character areas. Census tracts at district zoom (11–12.9)
  are shown wherever tract polygons exist (Peel and Durham in Phase 2).
- Rankings, class breaks and percentiles stay within each city. Brampton and Durham each need ≥ 10 areas with a
  value for a layer to be ranked (existing rule).
- Compare: `ct_area` is the same compare level as `tor_nbhd` and `mis_area` (D-130), so a Brampton tract can be
  compared with a Toronto neighbourhood; cross-city banner as E-17.
- The map's default view fits Toronto, Mississauga, Brampton and Durham. Search finds Brampton and Durham area names
  and addresses. `/nearby` sets `covered: true` and `city` for points in the new cities.
- Area pages: `/brampton/{slug}` and `/durham/{slug}`, slug from the name.

### 3.2 Census

- Characteristics mapped in `config/statcan-ct.yaml`: population, age groups, median age, households by size and
  type, dwellings by type, tenure, median dwelling value, median after-tax household income, low-income share
  (LIM-AT), unemployment rate, immigration status. Same census keys as Phase 1, so every census layer works.
- Suppressed values (StatCan symbol `x` / quality flags) are `suppressed`, never 0 (E-07).
- Mississauga: tract values come from the API too, for the census tract layer.

### 3.3 Safety (Peel)

- `crime_rate` for `ct_area` (Brampton) and for Mississauga character areas: Peel's rate per person × 1,000,
  labelled "per 1,000 residents (Peel Regional Police via Region of Peel, 2021 tool)". For a character area the
  value is the population-weighted mean of the tracts whose centroid falls inside it.
- Caveat text: "Peel's figure for each census tract, from the Region of Peel's 2021 Neighbourhood Information Tool.
  Not directly comparable with Toronto Police data."
- Durham: Safety reads "Not available" (no open tract-level data).

### 3.4 Development applications (Toronto)

- Overlay chip "Development applications": active applications as points (status not closed / approved more than
  2 years ago), coloured by the single overlay colour, tooltip with application type, address and status.
- Panel (Change section): "Active development applications within 1 km: N" with a link to the City's page.
- Metric `dev_apps_1km` per area for Toronto; other cities "Not available".

### 3.5 French

- `web/src/strings.fr.json` mirrors `strings.en.json` key for key; a test fails if a key is missing.
- Layer copy in French lives in `config/layers.fr.yaml` (name, legend label, tooltip label, value unit, caveat),
  merged into `/meta` as `layers[].fr`. The API stays language-neutral otherwise.
- Language choice: `?lang=fr` wins, then `localStorage.lang`, then the browser language (`fr*` → French), else
  English. Switching keeps the map state.
- Numbers and money format with `fr-CA` (e.g. `1 234,5`, `450 000 $`).
- Area pages and sitemap stay English in Phase 2.

## 4. Acceptance criteria

- [ ] AC2-01 A live build loads Brampton and Durham tracts with census values from the StatCan API; ≥ 95% of
      tracts with population ≥ 500 have `pop_total`, `income_median` and `owner_pct`.
- [ ] AC2-02 Brampton and Durham appear on the map with every census layer coloured, names as specified, and
      area pages at `/brampton/{slug}` and `/durham/{slug}`.
- [ ] AC2-03 Mississauga and Brampton Safety layers are coloured from Peel tract data; Durham shows Not available.
- [ ] AC2-04 `GET /areas?ids=tor_nbhd_095,ct_area_<a Brampton tract>` returns 200 with `mixed_cities: true`.
- [ ] AC2-05 Search for a Brampton secondary plan name and a Durham community returns those areas first.
- [ ] AC2-06 The Development applications overlay shows Toronto points and the panel line shows a count.
- [ ] AC2-07 With `?lang=fr` every visible UI string on the map, panel, compare, areas, sources and methodology
      screens is French; axe passes; numbers use `fr-CA`.
- [ ] AC2-08 All Phase 1 acceptance criteria still pass; `make check` green; red team re-run clean.

## 5. API changes

Additive only (Phase 1 clients keep working):

- `city` values gain `brampton` and `durham`; `unit` gains `ct_area`.
- `/meta` `i18n.fr` (French labels for layers, overlays, chips, metrics and breakdowns; D-138) and `cities[]`
  with id, label and bbox.
- Tract areas carry the municipality in their name (D-132); no separate `municipality` field in Phase 2.
- `/nearby` returns `dev_apps_1km` for Toronto points.

## 6. Data sources added

| Id | Source | Format | Licence |
|---|---|---|---|
| `statcan_ct` | StatCan census profile API, DF_CT 2021 | SDMX CSV | Statistics Canada Open Licence |
| `peel_ct_bram`, `peel_ct_mis`, `peel_crime_ct` | Region of Peel NIT 2021, census tracts with crime rate | ArcGIS JSON | Statistics Canada Open Licence (as published) |
| `bram_spa` | City of Brampton Official Plan Schedule G secondary plans | ArcGIS GeoJSON | City of Brampton open data terms (verify before launch) |
| `dur_ct` | Region of Durham 2021 census tracts | ArcGIS GeoJSON | Region of Durham Open Data Licence (verify) |
| `dur_muni`, `dur_comm` | Durham municipal boundaries and communities | ArcGIS GeoJSON | same |
| `tor_devapps` | City of Toronto Development Applications | CSV | Open Government Licence – Toronto |
| (none) | Brampton and Durham parks come from OpenStreetMap (D-135) | | ODbL |
