# GTA Atlas API

Base URL: `http://localhost:3000` directly, or `/api` through the web container (`http://localhost:8080/api/...`).
No accounts and no auth: the API is public and read-only except `POST /reports` (SPEC.md §15).

## Conventions

- JSON in and out. Unknown query and body fields are stripped.
- Errors always use one shape:

```json
{ "error": { "code": "VALIDATION_ERROR", "message": "q must be at least 3 characters", "details": [] } }
```

| Code | Status | When |
|---|---|---|
| `VALIDATION_ERROR` | 400 | bad query, path or body |
| `OUT_OF_COVERAGE` | 400 | `/nearby` point outside the GTA box |
| `REJECTED` | 400 | report honeypot filled |
| `NOT_FOUND` | 404 | unknown area id or route |
| `NO_LIVE_DATA` | 503 | no data version is live yet (first start, before the seed finishes) |
| `RATE_LIMITED` | 429 | per-IP limit hit (`retry-after` header set) |
| `INTERNAL` | 500 | anything else; generic message only |

- Rate limits per IP: 300 requests/min overall, `/search` 60/min, `POST /reports` 5 per 10 minutes. All set by env.
- Timestamps are ISO 8601 UTC. Distances are metres (integers). Money is whole dollars (integers) in rates config.
- Area ids: `tor_nbhd_NNN`, `mis_area_<slug>` (e.g. `mis_area_port-credit`), `ct_area_NNNNNNN.NN` (Brampton and
  Durham Region main areas, Phase 2, D-132), `ct_NNNNNNN.NN`, `peel_div_NN` (docs/DECISIONS.md D-106).
- Cities: `toronto`, `mississauga`, `brampton`, `durham` (Phase 2 added the last two; additive).
- Metric status: `ok`, `suppressed`, `low_confidence`, `not_available`, `stale` (SPEC.md §4).

---

## GET /health

Liveness plus a database check.

- 200 `{"status":"ok"}`
- 503 `{"error":{"code":"INTERNAL","message":"Database unavailable","details":[]}}`

---

## GET /meta

The live data version and everything the map needs to start. Cached; responds with `ETag` and honours
`If-None-Match` (304).

200:

```json
{
  "version": "v20261206",
  "built_at": "2026-12-06T03:00:00.000Z",
  "census_years": { "population": 2021, "income": 2021 },
  "tiles": { "areas": "/tiles/v20261206/areas.pmtiles", "points": "/tiles/v20261206/points.pmtiles",
             "overlays": "/tiles/v20261206/overlays.pmtiles", "heat": "/tiles/v20261206/heat.pmtiles",
             "table": "/tiles/v20261206/table.json" },
  "layers": [
    {
      "id": "l03", "name": "Schools", "icon": "school", "metric": "eqao_avg", "direction": "higher_better",
      "scale": "sequential", "ramp": "schools", "kind": "dock", "units": { "toronto": ["tor_nbhd", "ct"], "mississauga": ["mis_area", "ct"] },
      "legend_label": "% at or above provincial standard", "tooltip_label": "EQAO average",
      "caveat": "Test results are one measure of a school. …", "sources": ["ont_schools"], "phase": 1,
      "value_unit": "%", "year": "2023-2024",
      "classes": { "toronto": { "tor_nbhd": [58.1, 66.4, 71.0, 75.2, 80.3, 92.0], "ct": [55.0, 64.9, 70.2, 74.8, 79.9, 93.0] },
                   "mississauga": { "mis_area": [60.0, 67.2, 72.5, 76.8, 81.1, 90.4], "ct": null } },
      "scored": { "toronto": true, "mississauga": true }
    }
  ],
  "overlays": [ { "id": "l05", "name": "Future transit", "caveat": "Planned routes can change.", "sources": ["metrolinx_frtn"] } ],
  "chips": [ { "id": "schools", "name": "Schools", "inputs": [ { "layer": "l03", "weight": 1 } ] } ],
  "sources": [
    { "id": "ont_schools", "name": "School Information and Student Demographics", "publisher": "Government of Ontario",
      "licence": "Open Government Licence – Ontario", "url": "https://data.ontario.ca/…", "unit": "school",
      "period": "2023-2024", "last_refreshed": "2026-12-06", "limits": "Small schools may have hidden results.",
      "status": "ok", "attribution": "Contains information licensed under the Open Government Licence – Ontario.", "rounded": false }
  ],
  "areas_index": [ { "id": "tor_nbhd_070", "unit": "tor_nbhd", "city": "toronto", "name": "South Riverdale", "slug": "south-riverdale", "district": "Old Toronto" } ],
  "rates": { "as_of": "2026-01-01", "…": "see config/rates.yaml" },
  "zoom": { "ct_from": 11, "hex_from": 13, "district_until": 10 },
  "coverage_box": { "min_lat": 43.4, "max_lat": 44.5, "min_lng": -80.1, "max_lng": -78.6 },
  "cities": [
    { "id": "toronto", "label": "Toronto", "bbox": [-79.639, 43.581, -79.115, 43.855] },
    { "id": "brampton", "label": "Brampton", "bbox": [-79.889, 43.627, -79.63, 43.847] }
  ],
  "i18n": {
    "fr": {
      "layers": { "l03": { "name": "Écoles", "legend_label": "…", "tooltip_label": "Moyenne OQRE", "value_unit": "% atteignant la norme", "caveat": "…" } },
      "overlays": { "dev_apps": { "name": "Demandes d'aménagement", "caveat": "…" } },
      "chips": { "schools": "Écoles" },
      "metrics": { "dev_apps_1km": { "label": "Demandes d'aménagement actives à moins de 1 km", "unit": "demandes" } },
      "breakdowns": { "age_bands": { "label": "Âge", "unit": "% des habitants" } }
    }
  }
}
```

- `ramp`: the colour family of the layer group: `safety`, `schools`, `transit`, `people`, `housing`, `amenities`,
  `environment` (sequential, one hue each) or `diverging` (score vs average, `scale: "diverging"`) (D-157).
  `areas_index[].district` is the area's district or null (D-158).
- `layers[].district_classes`: 6 class breaks for the zoomed-out district view, ranked across the GTA, or null when
  the layer has no district values; `zoom.district_until`: the zoom below which districts are drawn (D-176).
  Both are absent in versions built before them.
- 503 `NO_LIVE_DATA` before the first version is live.

`classes[city][unit]` hold 6 break values (5 classes) for each display unit, or `null` when that unit has no
scored values in that city. Breaks are computed per city and unit after winsorizing at the 1st/99th percentile and
excluding `low_confidence` areas. `scored[city]` is false when a layer has fewer than 10 units in that city.
L13 (Languages and origins) never appears in `layers` (panel only).

Phase 2 (additive): `layers[].units`, `classes` and `scored` have a key for every city; `cities` lists the cities
with areas in this version, in display order, with `[west, south, east, north]` bounding boxes; `i18n.fr` holds the
French labels from `config/layers.fr.yaml` (D-138); `overlays` includes `dev_apps` (active Toronto development
applications, points in `overlays.pmtiles` with `type: "dev_app"` and a one-line `label`).

Availability (additive, D-173; absent in versions built before it, which clients treat as unknown):

- `layers[].availability[city]`: `ok` (values for ≥ 90% of populated areas), `partial` (some areas only, e.g. flood
  maps cover part of Durham Region), `no_source` (no source in this build covers the city), `not_loaded` (the source
  covers it but has no data in this build), `not_offered` (the spec does not promise the layer there).
  `{ "l24": { "toronto": "ok", "mississauga": "ok", "brampton": "ok", "durham": "no_source" } }`
- `overlays[].rows`: features of the overlay in this build (hatched "no flood map" areas not counted). `0` means
  the overlay has no data; the map says so instead of drawing nothing.

---

## GET /areas/:id

Full panel data for one area.

- Path: `id` must match the id pattern, else 400 `VALIDATION_ERROR`. Unknown id → 404 `NOT_FOUND`.

200:

```json
{
  "id": "tor_nbhd_070",
  "unit": "tor_nbhd",
  "name": "South Riverdale",
  "slug": "south-riverdale",
  "city": "toronto",
  "district": "Old Toronto",
  "tract": null,
  "parent": null,
  "children": ["ct_5350012.00"],
  "population": 27876,
  "centroid": { "lat": 43.6587, "lng": -79.3386 },
  "bbox": [-79.36, 43.64, -79.31, 43.67],
  "low_confidence_reason": null,
  "metrics": {
    "crime_rate": { "label": "Major crimes", "value": 18.4, "unit": "per 1,000 residents, 3-yr avg", "pct_city": 71,
                    "city_median": 9.1, "class": 3, "year": "2023-2025", "source": "tps_mci", "status": "ok" }
  },
  "breakdowns": {
    "age_bands": { "label": "Age", "unit": "% of residents", "year": "2021", "source": "census_2021", "status": "ok",
                   "items": [ { "label": "0 to 4", "value": 5.1, "count": 1420 } ] }
  },
  "nearby_permits": [ { "address": "100 Example St", "units": 120, "year": 2024, "distance_m": 450 } ],
  "nearby_child_care": [ { "name": "Riverdale Child Care Centre", "address": null, "spaces": 49, "distance_m": 310 } ],
  "nearby_schools": [
    { "name": "Riverdale Junior Public School", "kind": "public", "level": "elementary", "board": "Toronto DSB",
      "eqao": 66.7, "website": null, "distance_m": 220 },
    { "name": "Riverdale Montessori", "kind": "private", "level": "elementary", "board": null,
      "eqao": null, "website": "https://example.ca/", "distance_m": 540 }
  ],
  "updated": "2026-12-06",
  "version": "v20261206"
}
```

`district` is the former municipality for Toronto neighbourhoods and their tracts (`Etobicoke`, `North York`,
`Old Toronto`, ...), the municipality for Durham areas, the secondary plan area for Brampton areas, else null.
`tract` is the Statistics Canada census tract code for tract units (`ct`, `ct_area`), else null; tract `name`s are
human place names (D-158), so the code is shown as secondary text.

`pct_city` is the within-city percentile oriented so 100 is best for the layer's direction (null for neutral
layers and for cities where the layer is not scored). `value` is null whenever `status` is `suppressed` or
`not_available`; it is never 0 in place of a hidden value (E-07).

`nearby_permits` (up to 5, largest first) follows the rules of the recent-construction metrics (L24, D-174): only
permits within 1 km of the area centre, issued in the period given by `metrics.major_permits_1km.year`, from the
area's own city's permit files, each permit number once. It is empty when the city has no permit source
(`major_permits_1km.value` is null). `major_permits_1km` counts the permits in that same set with 10 or more new homes.

`nearby_child_care` (up to 10, closest to the area centre first) names the licensed child care centres that
`metrics.childcare_count_1km` counts: every centre within 1 km of the area centre. `spaces` is the licensed capacity
where the source publishes it (City of Toronto file only), else null; `address` comes from Ontario's file (outside
Toronto), else null. The count metric can be larger than the list. Empty for Peel police divisions (D-182).

`nearby_schools` (up to 12, closest to the area centre first) names the schools inside the area or within 1 km of its
centre: `kind: "public"` for publicly funded elementary and secondary schools (public, Catholic and French boards;
`board` and `eqao`, the EQAO average, which is null when hidden or not available) and `kind: "private"` for schools on
Ontario's private school list (`website`, where fees are posted; no EQAO, D-180). Empty for Peel police divisions (D-182).

---

## GET /areas?ids=a,b,c

Compare data: the same records as `GET /areas/:id`, in the order requested.

- `ids`: 1–3 comma-separated ids. More than 3, a malformed id, duplicates, or mixed units → 400 `VALIDATION_ERROR`.
  Any unknown id → 404 `NOT_FOUND`.

200: `{ "areas": [ { …area record… } ], "mixed_cities": false }`

`mixed_cities: true` tells the client to hide percentiles and show the cross-city banner (FR-13, E-17).

---

## GET /places/:id

One map point's details, for the card that opens when a point is clicked (D-183). No auth. `Cache-Control:
public, max-age=300`.

- `id`: the point's id from the points or overlays tiles, `<source>:<source id>` (letters, digits, spaces and
  `. _ : -`, at most 170 characters). Malformed → 400 `VALIDATION_ERROR`.
- Only types the map draws are served: `school`, `private_school`, `child_care`, `hospital`, `library`,
  `community_centre`, `grocery`, `station`, `permit`, `dev_app`, `pharmacy`, `cafe`, `clinic`, `health_centre`,
  `park` (D-184). Any other id, or an unknown one → 404 `NOT_FOUND`.

200:

```json
{
  "id": "osm:n1", "type": "grocery", "name": "Annex Market 1", "lat": 43.67, "lng": -79.4, "source": "osm",
  "address": "100 Fixture Street", "website": null, "opening_hours": "Mo-Su 08:00-22:00",
  "facts": { "wheelchair": "yes" }
}
```

`address`, `website` and `opening_hours` are null when the source has none; `website` is only ever a plain http(s)
URL. `facts` holds only the values the source publishes for that point (a missing value is left out, never 0 or ""):

| type | facts keys |
|---|---|
| `school` | `level`, `board`, `board_type` (`public`, `catholic`, …), `eqao` (%, only when published), `eqao_year`, `g3_reading`, `g3_writing`, `g3_math`, `g6_reading`, `g6_writing`, `g6_math`, `g9_math`, `osslt` (% numbers), `board_lookup_url` |
| `private_school` | `level`, `program`, `offers_ossd` (boolean); `address` ends with the postal code; `website` is where fees are posted |
| `child_care` | `spaces` (City of Toronto file only) |
| `hospital`, `health_centre` | `kind` (Ministry of Health service type) |
| `park` | `area_ha` (hectares, one decimal) |
| `cafe` | `category` (`cafe`, `restaurant`, `fast_food`), `cuisine`, plus the OpenStreetMap keys below |
| `station` | `mode` (`subway`, `lrt`, `go`, `transitway`), `frequent` (boolean) |
| `permit` | `units` (new homes), `year` |
| `dev_app` | `application_type` (`rezoning`, `site_plan`, `condominium`, `subdivision`, `part_lot` or the source's own text), `status`, `submitted`, `description`; `website` is the application's page |
| `library`, `community_centre`, `grocery`, `pharmacy`, `clinic` | `operator`, `wheelchair` (`yes`, `no`, `limited`) from OpenStreetMap |

---

## GET /search?q=

Area names first (from the database), then addresses and postal codes (geocoder, through the server).

- `q`: 3–200 characters after trimming, else 400 `VALIDATION_ERROR`.
- At most 6 results. Results outside Toronto and Mississauga are dropped. Queries are never logged.
- Area matches cover the name, the district (`etobicoke` finds every Etobicoke neighbourhood) and the tract code
  prefix. The sublabel adds the district when there is one (D-158).

200:

```json
{
  "results": [
    { "type": "area", "label": "South Riverdale", "sublabel": "Toronto neighbourhood · Old Toronto", "area_id": "tor_nbhd_070",
      "city": "toronto", "lat": 43.6587, "lng": -79.3386, "approximate": false },
    { "type": "address", "label": "1 Queen St E", "sublabel": "Toronto", "area_id": "tor_nbhd_073",
      "city": "toronto", "lat": 43.6525, "lng": -79.3791, "approximate": false },
    { "type": "postal_code", "label": "M4M 1A1", "sublabel": "Approximate location from postal code",
      "area_id": "tor_nbhd_070", "city": "toronto", "lat": 43.66, "lng": -79.34, "approximate": true }
  ],
  "geocoder": "ok"
}
```

- `geocoder` is `ok`, `unavailable` (down or rate limited: area matches still returned, E-20) or `skipped`.
- A PO box query returns no address results and `notice: "Not a physical address"` (E-21). Unit numbers are
  stripped before geocoding (`Unit 5, 10 Main St` → `10 Main St`).

---

## GET /nearby?lat=&lng=

Everything near a point, plus the area containing it.

- `lat`, `lng`: numbers. Outside the GTA box (lat 43.40–44.50, lng −80.10…−78.60) → 400 `OUT_OF_COVERAGE`.
  Missing or non-numeric → 400 `VALIDATION_ERROR`.

200:

```json
{
  "point": { "lat": 43.66, "lng": -79.34 },
  "covered": true,
  "city": "toronto",
  "area": { "id": "tor_nbhd_070", "name": "South Riverdale", "unit": "tor_nbhd", "city": "toronto" },
  "ct": { "id": "ct_5350012.00", "name": "Census tract 5350012.00" },
  "near_border": { "id": "tor_nbhd_069", "name": "Blake-Jones", "distance_m": 40 },
  "schools": {
    "elementary": [ { "id": "sch_123", "name": "Example PS", "board": "Toronto DSB", "board_type": "public",
                      "distance_m": 420, "eqao": { "value": 74.3, "year": "2023-2024", "status": "ok" },
                      "board_lookup_url": "https://…" } ],
    "secondary": []
  },
  "private_schools": [ { "id": "on_private_schools:880655-M2J4G8-211", "name": "Example Private School",
                         "level": "elementary and secondary", "program": "Site based only", "offers_ossd": true,
                         "website": "https://www.example-school.ca/", "distance_m": 970, "lat": 43.77, "lng": -79.33 } ],
  "hospital": { "id": "hosp_1", "name": "Example Hospital", "distance_m": 2100, "lat": 43.65, "lng": -79.35 },
  "grocery": null, "park": null, "library": null, "community_centre": null, "child_care": null,
  "rapid_transit": { "id": "stn_1", "name": "Example Station", "distance_m": 900, "lat": 43.66, "lng": -79.35 },
  "highway_onramp": null,
  "flood": { "status": "outside", "label": "This address is outside the regulatory flood plain." },
  "noise": { "airport_zone": null, "highway_m": 1200, "rail_m": 350, "label": null },
  "internet": { "technology": "Fibre", "max_down_mbps": 1000, "meets_50_10": true, "year": "2025" },
  "dev_apps_1km": 14,
  "board_lookup_note": "Confirm your designated school with the board"
}
```

- `flood.status`: `inside`, `near_edge` (within 30 m of the edge), `outside`, or `not_available` (no flood map
  covers the point; never reported as `outside`, AC-17).
- 3 nearest elementary and 2 nearest secondary schools across all four boards (FR-11).
- `private_schools`: up to 3 private schools within 3 km, closest first (D-180), from Ontario's private school lists.
  They have no EQAO results. `level` is `elementary`, `secondary` or `elementary and secondary`. `website` is the
  school's own site (an `https://` or `http://` URL) or `null`; Ontario publishes no fees, so this is where fees are.
  `offers_ossd` is `null` when the school has no contact record. Empty list when none is within 3 km.
- `dev_apps_1km`: active development applications within 1 km (D-137, D-160): Toronto, Mississauga (site plans)
  and Brampton; `null` where the city publishes none (Durham).
- `ct`: the census tract at the point (`ct_…` in Mississauga, `ct_area_…` in Brampton and Durham).
- Outside the four cities but inside the box: `covered: false`, `city: null`, `area: null`, schools still
  filled, other fields may be null (E-02).

---

## POST /reports

Report a number that looks wrong (FR-20).

Body:

| Field | Type | Rules |
|---|---|---|
| `area_id` | string | required, area id pattern, must exist (else 404) |
| `metric` | string | optional, 1–64 chars, `[a-z0-9_]` |
| `comment` | string | required, 1–1,000 chars after trimming |
| `email` | string | optional, valid email, ≤ 254 chars |
| `website` | string | honeypot: must be absent or empty, else 400 `REJECTED` |

201:

```json
{ "id": "6f1c…", "status": "received", "created_at": "2026-12-06T03:10:00.000Z" }
```

The email is never echoed or logged. 429 `RATE_LIMITED` after 5 reports per IP per 10 minutes.

---

## Static files (served by `web`, not the API)

| Path | What |
|---|---|
| `/` and SPA routes | React build |
| `/tiles/v{version}/*.pmtiles` | PMTiles archives (range requests, immutable cache) |
| `/tiles/v{version}/table.json` | every `tor_nbhd` and `mis_area` with each layer's value, percentile and status (area list and no-WebGL view; D-122) |
| `/toronto/{slug}`, `/mississauga/{slug}` | pre-rendered area pages of the live version |
| `/sitemap.xml`, `/robots.txt` | sitemap of the live version |
