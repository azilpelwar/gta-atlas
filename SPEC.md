# GTA Atlas — Product Spec v1

Dec 5, 2026 · @Ankur

This spec defines what Phase 1 builds and how it behaves. Research, data source verification and Phase 2 background are in Research and data sources.

## 1. Overview

**Product:** **GTA Atlas (atlas.zilpelwar.com)**, a free, no-login web map that lets people compare GTA neighbourhoods on safety, schools, transit, people, housing and cost, using only government and otherwise licensed data. Phase 1 covers the City of Toronto and the City of Mississauga.

**Problem:** the data a home buyer needs is spread across 10+ government sites, uses different area boundaries, and is hard to compare across city lines. Existing tools cover one city, one topic, or hide their sources.

**Primary user:** a household deciding where to buy a home in Toronto or Mississauga.

**Secondary users:** renters and newcomers choosing where to live; real estate agents and investors researching areas.

**Positioning:** a neighbourhood guide, not a listing site. It shows open data about areas (people, schools, safety, transit, costs, rents). It does not show anything tied to individual homes (listings, photos, sold prices, price history, home value estimates), which apps like HouseSigma get through TRREB's licensed MLS feed.

**Business model:** non-commercial. Free, no ads, no paid features, no data sales. Revisit the licensing section before any of that changes.

### Goals

1. A first-time visitor gets a useful, personalized map within 10 seconds, without reading instructions.
2. Every number on the site shows its source, unit and year.
3. Users can compare up to 3 areas side by side.
4. The site is fast on mobile and costs under CAD $10/month to run at launch.

### Non-goals (Phase 1)

- User accounts, saved searches, alerts
- Live listings, sale prices from scraped sites, or MPAC assessed values
- Commute or route times (users check Google Maps)
- A single "best neighbourhood" ranking
- Any score or filter based on ethnicity, religion or other protected characteristics
- Cities outside Toronto and Mississauga
- Predictions (future prices, future crime)
- Fraser Institute school rankings or any other copyrighted school ranking (EQAO results only)
- Ads, paid tiers or commercial use of any data

### Success metrics (first 3 months after launch)

| Metric | Target |
| --- | --- |
| Visitors who interact with the map (click an area, change layer or pick priorities) | 60%+ of sessions |
| Sessions that open an area panel | 40%+ |
| Sessions that use Compare | 10%+ |
| Median time to first map render on 4G mobile | under 2.5 s |
| Data errors reported and confirmed | 0 open longer than 14 days |

Targets are initial guesses to revisit after launch.

## 2. User stories and key flows

### User stories

| ID | As a… | I want to… | So that… |
| --- | --- | --- | --- |
| US-01 | buyer | pick what matters to me and see the map coloured by it | I find candidate areas fast |
| US-02 | buyer | search an address I'm considering | I see the facts for that exact location |
| US-03 | buyer | click an area and see all its facts in one place | I don't visit 10 government sites |
| US-04 | buyer | compare 2–3 areas side by side | I can choose between finalists |
| US-05 | buyer | see which schools are near an address and their results | I judge school quality |
| US-06 | buyer | estimate property tax and land transfer tax for a price | I know the real cost |
| US-07 | buyer | see planned transit lines | I know what will change nearby |
| US-08 | any user | see where each number came from and how old it is | I can trust it |
| US-09 | any user | share a link to exactly what I'm looking at | my partner sees the same view |
| US-10 | any user | use it comfortably on my phone | I can check while house hunting |
| US-11 | any user | report a number that looks wrong | errors get fixed |

### Flow A: first visit (desktop or mobile)

1. Page loads; full-screen map of Toronto + Mississauga appears, coloured by the default layer (Schools).
2. Welcome card appears over the map: "What matters to you?" with priority chips and a Skip link.
3. User picks 1–4 chips and taps "Show me". Map recolours to the "My match" layer; legend updates.
4. User hovers (desktop) or taps (mobile) an area; tooltip shows name, match score and top 3 facts.
5. User clicks; area panel opens with full details.

### Flow B: check a specific address

1. User types an address or postal code in search; suggestions appear after 3 characters.
2. User picks a result; map flies to the point, drops a pin, and opens the panel for the area containing it.
3. Panel shows a "Nearby" block: closest 3 elementary and 2 secondary schools with distance and EQAO results, nearest rapid transit station, and a link to the school board's address lookup to confirm the designated school.

### Flow C: compare

1. From any panel or tooltip, user taps "+ Compare". A tray appears at the bottom with that area.
2. User adds up to 3 areas. Tapping "Compare" opens a side-by-side table.
3. Each row highlights the better value per metric (higher or lower, depending on the metric). Units and years are in row labels.

### Flow D: cost check

1. In any panel, user opens "Costs" and enters a price.
2. Calculator shows estimated annual property tax, Ontario land transfer tax, Toronto municipal land transfer tax (Toronto only), and first-time buyer rebates if the box is ticked.

## 3. Scope by phase

| Area | Phase 1 (this spec) | Phase 2 |
| --- | --- | --- |
| Cities | Toronto, Mississauga | York Region, Brampton, Durham, Halton (in that order) |
| Safety | Toronto crime (hex grid + neighbourhood), Toronto pedestrian/cyclist collisions, Mississauga crime by Peel police division | Peel by census tract/ward if the information request succeeds |
| Schools | School points with EQAO results; board lookup links | Catchment polygons if boards share files |
| People and homes | Population, density, age, households with children, languages, immigration, ethnocultural mix (descriptive only), income, housing type, tenure, dwelling age, 2021 dwelling value | 2026 Census when released |
| Transit | Distance to rapid transit; frequent stops; planned lines (Metrolinx) | — |
| Costs | Property tax + land transfer tax calculator; link to TRREB price tables | TRREB benchmark prices on map (permission needed) |
| Amenities | Hospitals and health services, grocery stores, parks, libraries and community centres, highway access, walkability count, broadband (panel), licensed child care | — |
| Change | Planned transit lines; recent construction nearby (building permits, last 5 years) | Zoning, major development applications |
| Environment | Noise: Pearson and Billy Bishop airport noise zones, closeness to highways and rail lines; flood risk (regulatory flood plain); heat exposure (summer surface temperature, tree canopy) | Future-climate flood and heat projections |
| Product | Map, welcome card, priorities, layer dock, overlays, tooltip, area panel, compare, search, calculator, sources page, area pages, share links, report-a-problem | More cities, French language |

**Phase 1 effort:** about 125–135 hours (estimate, including the amenity, noise, child care, building permit, flood and heat layers). **Phase 1 is done** when every acceptance criterion in section 13 passes.

## 4. Geography and data model

### Area units

| Unit ID | What it is | Used for | Notes |
| --- | --- | --- | --- |
| `tor_nbhd` | Toronto's 158 social planning neighbourhoods | Default display in Toronto; area pages; crime rates | Official City boundaries; built from census tracts |
| `mis_area` | Mississauga named areas (City character areas, or groups of census tracts) | Default display in Mississauga; area pages | Final choice is open decision D-02 |
| `ct` | 2021 StatCan census tracts | Zoomed-in display for census layers | Join key for census data in both cities |
| `hex` | H3 hexagons, resolution 8 (about 0.74 km² each) | Toronto crime and collisions at close zoom | Built from incident points; never used for census data |
| `peel_div` | Peel Regional Police divisions covering Mississauga | Mississauga crime | Coarse; never subdivided |
| `school` | School points | Schools layer and "Nearby" block | From the provincial school file |

### Zoom rules

| Map zoom | Census layers | Toronto crime / collisions | Mississauga crime |
| --- | --- | --- | --- |
| Below 11 (city view) | `tor_nbhd` / `mis_area` | `tor_nbhd` rate | `peel_div` |
| 11 to 12.9 (district view) | `ct` | `tor_nbhd` rate | `peel_div` |
| 13 and above (street view) | `ct` | `hex` counts (3-year total) | `peel_div` |

Thresholds are config values, tuned during build. Rules that never change: a layer never displays at a finer unit than its source; the panel always names the unit; switching units never changes the selected area silently (the panel says "Showing census tract 5350012.00 inside Leslieville").

### Area record (one JSON file per area, per unit)

```json
{
  "id": "tor_nbhd_070",
  "unit": "tor_nbhd",
  "name": "South Riverdale",
  "city": "toronto",
  "parent": null,
  "children": ["ct_5350012.00", "..."],
  "population": 0,
  "metrics": {
    "crime_rate": { "value": 0, "unit": "per 1,000 residents, 3-yr avg", "pct_city": 0, "year": "2023-2025", "source": "tps_mci", "status": "ok" }
  },
  "updated": "2026-12-05"
}
```

`status` is one of `ok`, `suppressed` (source hid the value), `low_confidence` (small population or few events), `not_available` (source has no data at this unit), `stale` (refresh failed; showing last good value).

### Layer config (one entry per layer)

| Field | Meaning |
| --- | --- |
| `id`, `name`, `icon` | Identity and display |
| `units` | Units this layer exists at, per city |
| `metric` | Field in the area record |
| `direction` | `higher_better`, `lower_better` or `neutral` (neutral layers never feed scores) |
| `scale` | `sequential` or `diverging`; colour ramp ID |
| `classes` | Quantile breaks (5 classes), computed per city |
| `legend_label`, `tooltip_label` | Copy |
| `caveat` | One-line warning shown in legend and panel |
| `sources` | Source IDs, linked to the Sources page |
| `phase` | 1 or 2 |

## 5. Phase 1 layer catalogue

Each layer is coloured by 5 quantile classes computed within each city. Direction says whether a higher value is better for priorities; neutral layers are shown but never scored.

| ID | Layer (dock name) | Metric | Units | Direction | Source | Caveat shown to users |
| --- | --- | --- | --- | --- | --- | --- |
| L01 | Safety | Major crimes (assault, break and enter, auto theft, robbery, theft over) per 1,000 residents, 3-year average | Toronto: `tor_nbhd`, `hex` (counts); Mississauga: `peel_div` | Lower better | TPS Major Crime Indicators; Peel annual statistical report | "Police-reported crime. Busy commercial areas have high rates because visitors are not counted as residents. Mississauga is shown by police division only." |
| L02 | Road safety | Pedestrian + cyclist collisions causing serious injury or death, per 1,000 residents, 5-year total | Toronto: `tor_nbhd`, `hex` | Lower better | TPS collisions / KSI | "Police-reported only; studies show about half of injuries reach police data. Toronto only." |
| L03 | Schools | Average % of students at or above the provincial standard, across Grade 3/6 reading, writing, math | `school` points; area value = average of schools inside or nearest 3 | Higher better | Ontario School Information and Student Demographics | "Test results are one measure of a school. Small schools may have hidden results. Data year shown." |
| L04 | Transit access | Walking distance (m) from area population centre to nearest subway, LRT, GO or Transitway station; count of stops with 15-min-or-better weekday service within 500 m | `ct`, `tor_nbhd`, `mis_area` | Lower distance better | TTC, MiWay, GO GTFS | "Straight-line walking distance estimate." |
| L05 | Future transit | Planned and under-construction lines and stations | Overlay (lines) | Neutral | Metrolinx Frequent Rapid Transit Network | "Planned routes can change." |
| L06 | Population density | Residents per km² | `ct`, area | Neutral | Census 2021 | "2021 Census." |
| L07 | Families | % of households with children under 18 | `ct`, area | Neutral (scored only via the Family-friendly priority) | Census 2021 | — |
| L08 | Income | Median after-tax household income | `ct`, area | Neutral | Census 2021 | "2020 incomes, reported in the 2021 Census." |
| L09 | Home values | Median owner-estimated dwelling value | `ct`, area | Neutral (shown with Affordability) | Census 2021 | "What owners estimated in 2021, not current sale prices." |
| L10 | Housing type | % detached, semi, row, apartment under 5 storeys, apartment 5+ storeys | `ct`, area | Neutral | Census 2021 | — |
| L11 | Owners vs renters | % owner households | `ct`, area | Neutral | Census 2021 | — |
| L12 | Affordability | Share of households spending 30%+ of income on shelter | `ct`, area | Lower better | Census 2021 | "2021 Census." |
| L13 | Languages and origins | Visible minority groups, ethnic origins, languages spoken at home, immigrant share (as percentages) | Panel only (no map colouring) | Neutral, never scored | Census 2021 | "Shown for information only. Not used in any score or filter." |

**Layers in the dock (Phase 1):** My match (when priorities are set), Safety, Road safety, Schools, Transit access, Affordability, Home values, Rents, Families, Density, Income, Hospitals, Groceries, Parks, Everyday amenities, Highway access, Child care, Recent construction, Heat exposure. **Overlays:** Future transit, Airport noise zones, Highways and rail, Flood risk. **Panel only:** Housing type, Owners vs renters, Languages and origins, Internet, full People panel (section 5, People panel).

L13 is never a map colouring because a choropleth of population groups invites "avoid this area" readings (decision D-04 confirms whether it ships in Phase 1 at all).

### People panel (census, per area)

The area panel's People and Homes sections show these 2021 Census items as percentages, with counts on hover. Same source and level of detail as the demographic sections in listing apps.

| Topic | Items shown |
| --- | --- |
| Population | Total, density, change since previous census |
| Age | Age pyramid in 5-year bands; median age |
| Households | Household size; couples with/without children; one-parent; one-person |
| Income | Median and average household income; share of households in each income bracket; low-income share |
| Work | Occupation groups; industries; unemployment rate |
| Education | Highest certificate, diploma or degree |
| Languages and origins | Languages spoken at home; mother tongue; immigrant and non-permanent resident share; visible minority groups; top ethnic or cultural origins |
| Homes | Dwelling type; owners vs renters; dwelling age; owner-estimated value; shelter cost share |

Rule: these are descriptive only. None of the Languages and origins items colour the map, feed My match, appear as a filter, or go into a URL.

### L14 Rents (added)

| ID | Layer | Metric | Units | Direction | Source | Caveat |
| --- | --- | --- | --- | --- | --- | --- |
| L14 | Rents | Average purpose-built rent by bedroom count | CMHC rental market zones (coarser than census tracts) | Neutral | CMHC Housing Market Information Portal | "Purpose-built rental apartments only; excludes condo and basement rentals. Shown by CMHC zone." |

L14 appears in the Homes section of the panel and as a dock layer at its own zone level (it never subdivides).

### Amenity, access and noise layers (Phase 1)

These answer the everyday questions renters and buyers ask: what's nearby, how easy is it to get out, and how loud is it.

| ID | Layer | Metric | Units | Direction | Source | Caveat |
| --- | --- | --- | --- | --- | --- | --- |
| L15 | Hospitals and health | Distance to nearest hospital; count of community health centres and family health teams within 2 km | `ct`, area; points in panel | Lower distance better | Ontario hospital locations; Ministry of Health service provider locations (MOHSERLO) | "Walk-in clinics come from OpenStreetMap and may be incomplete." |
| L16 | Groceries | Distance to nearest supermarket or grocery store; count within 1 km | `ct`, area | Lower distance better | OpenStreetMap (shop=supermarket, grocery) | "Community-mapped; may miss small stores." |
| L17 | Parks | Park area per 1,000 residents; share of residents within 500 m of a park | `ct`, area | Higher better | City of Toronto parks data; Mississauga parks data (names to confirm); OpenStreetMap fallback | — |
| L18 | Libraries and community centres | Distance to nearest library branch and community/recreation centre | `ct`, area; points in panel | Lower better | City open data; StatCan recreation facilities database; OpenStreetMap fallback | — |
| L19 | Everyday amenities (walkability) | Count of daily needs (grocery, pharmacy, café/restaurant, school, park, transit stop) within 800 m (about a 10-minute walk) | `ct`, area | Higher better | OpenStreetMap + layers above | "Our own simple count, not Walk Score®." |
| L20 | Highway access | Driving-entrance distance: straight-line distance to the nearest 400-series or QEW/Gardiner/DVP on-ramp | `ct`, area | Lower better (for access) | OpenStreetMap motorway junctions | "Straight-line distance; not a drive time." |
| L21 | Noise exposure | Flags and distances: inside an airport noise zone (NEF 25+), distance to nearest highway, distance to nearest active rail line | Overlay outlines + panel values | Lower better | Pearson airport operating area and NEF contour map (traced from PDF); Transport Canada Billy Bishop noise contour report; OpenStreetMap highways and rail | "Approximate. Airport noise zones are planning contours; actual noise varies with runway use and flight paths." |
| L22 | Internet | Broadband availability along the street (technology and speed tier) | Panel only (250 m road segments) | Neutral | ISED National Broadband Data | "Availability, not measured speed." |

**How they appear:**

- Dock layers: Hospitals, Groceries, Parks, Everyday amenities, Highway access.
- Overlays (toggle chips): Airport noise zones, Highways and rail (with 150 m and 300 m bands).
- Panel "Nearby" block (from a search pin or area centre): nearest hospital, grocery store, park, library, community centre, highway on-ramp, rapid transit station, with distances; noise flags; internet availability.
- Panel copy for noise: "Inside the Pearson airport noise zone (NEF 25+). Mississauga requires buyers of new homes here to be notified about aircraft noise."

**Notes and edge cases:**

- OpenStreetMap is refreshed monthly. Missing stores or parks are reported via Report a problem and can be fixed on OpenStreetMap directly.
- Distances are straight-line in Phase 1. If walking-network distances are added later, label the change.
- The NEF contour trace is a one-time manual step with a second-person check; re-trace only when the airport publishes a new map.
- Flight paths shift with wind and runway use. The site shows planning noise zones only, never "you will hear planes".
- Broadband availability is near-universal in both cities at the published speed markers, so L22 is panel information only; it never colours the map.

### Child care and recent construction (Phase 1)

| ID | Layer | Metric | Units | Direction | Source | Caveat |
| --- | --- | --- | --- | --- | --- | --- |
| L23 | Child care | Licensed child care centres within 1 km; licensed spaces per 100 children aged 0–4 | `ct`, area; points in panel | Higher better | Ontario licensed child care facilities (monthly) | "Licensed centres only; doesn't show waitlists or vacancies." |
| L24 | Recent construction | New residential units with issued building permits in the last 5 years; count of major permits (new buildings) within 1 km | `ct`, area; points in panel | Neutral | City of Toronto building permits (active and cleared); City of Mississauga issued building permits | "A permit isn't a finished building; some projects stall." |

**How they appear:** Child care is a dock layer and part of the Family-friendly chip (added as an input with equal weight). Recent construction is a dock layer and a "Changing nearby" block in the panel listing the largest permits within 1 km (address, units, permit year). It never feeds My match, because more construction is good for some buyers and bad for others.

**Edge cases:** permits are matched to areas by their address point; permits without a usable location are counted citywide but not mapped. Toronto and Mississauga permit categories differ, so the layer uses only "new residential units", which both cities report. Refresh monthly.

### Flood and heat risk (Phase 1)

Listing apps show flood and heat scores from commercial climate-risk providers. This site builds its own from public data instead: official flood plain maps and satellite surface temperature.

| ID | Layer | Metric | Units | Direction | Source | Caveat |
| --- | --- | --- | --- | --- | --- | --- |
| L25 | Flood risk | Inside the regulatory flood plain (yes/no) for a searched address; share of the area's land inside it | Overlay polygons + panel | Lower better | TRCA regulatory flood plain (Toronto and east Mississauga); Credit Valley Conservation floodplain layers from its GeoHub, under the CVC Open Data Licence (rest of Mississauga; download format to confirm) | "Based on official flood plain maps for a severe storm (Hurricane Hazel or 100-year, whichever is larger). Doesn't cover basement flooding from sewers. Confirm with the conservation authority before buying." |
| L26 | Heat exposure | Average summer daytime land surface temperature compared with the city average (°C hotter or cooler); tree canopy share | `ct`, area, and a 100 m grid at close zoom | Lower better | Landsat Collection 2 surface temperature (USGS, free), averaged over several summers; tree canopy from city open data or derived from satellite vegetation index | "Ground surface temperature from satellites, not air temperature. Shows which areas run hotter on summer days." |

**How they appear:** Flood risk is an overlay toggle (blue outline) and a panel line: "This address is inside / outside the regulatory flood plain." Heat exposure is a dock layer (cool-to-warm colour ramp) and a panel line: "About 3 °C hotter than the Toronto average on summer days; 18% tree canopy." Neither feeds My match in Phase 1.

**Rules and edge cases:**

- If Credit Valley Conservation's layer isn't downloadable at build time, Mississauga areas outside TRCA coverage show hatched "Flood map not available here", never "not in flood plain".
- An address within 30 m of the flood plain edge says "Near the flood plain edge", because map lines are approximate.
- Heat uses cloud-free summer scenes from at least 3 years to avoid one unusual summer; the panel names the years.
- Peel Public Health's heat vulnerability index is not used: it mixes in social and health factors, and Toronto has no equivalent open layer, so the two cities wouldn't match.
- Phase 2 can add future-climate projections; Phase 1 shows current conditions only.

## 6. Priorities and scoring rules

The only combined score is **My match**, built from priorities the user picks. There is no default "best area" ranking.

### Priority chips

| Chip | Inputs (layer IDs) | Notes |
| --- | --- | --- |
| Schools | L03 |  |
| Safety | L01, L02 (Toronto); L01 only (Mississauga) | L01 weighted 2× L02 |
| Transit | L04 |  |
| Affordability | L12 (lower better), L09 (lower better) | Equal weight |
| Family-friendly | L07 (higher better), L03, L02, L23 | Equal weight |
| Quieter streets | L06 (lower better), L02, L21 (lower better) | Equal weight |

### Formula

1. For each input layer, compute the area's percentile rank within its own city (0–100), oriented so 100 is best for that priority.
2. Chip score = weighted mean of its input percentiles.
3. My match = weighted mean of chosen chip scores. Default weight 1 per chip; a slider sets 0 (off) to 3.
4. Round to a whole number and show as "Match 78 / 100".

```latex
\text{match}(a) = \frac{\sum_{p \in P} w_p \cdot s_p(a)}{\sum_{p \in P_a} w_p}
```

where P is the set of chosen priorities and P\_a is the subset with data for area a.

### Rules

- **Within-city ranking only.** Percentiles are computed separately for Toronto and Mississauga. The legend says "Ranked within each city". Compare across cities shows raw values, never percentiles.
- **Missing data:** if an area has no value for an input, that input drops out and weights renormalize. The tooltip says "Partial match: 2 of 3 priorities". If fewer than half the chosen priorities have data, the area shows grey with "Not enough data".
- **Too few units:** a layer with fewer than 10 units in a city (for example Mississauga crime by police division) does not feed My match in that city. The chip shows "Safety not scored in Mississauga: data only by police division".
- **Low confidence:** areas under 500 residents, or crime/collision layers with fewer than 10 events in the period, get `low_confidence`: drawn with hatching, excluded from percentile breaks, shown with a note.
- **Ties and outliers:** percentiles use average rank for ties. Raw values are winsorized at the 1st and 99th percentile before computing class breaks, so one extreme area (for example the downtown core's crime rate) doesn't flatten the colours.
- **Neutral layers** (density, income, housing type, languages) never enter a score unless a chip lists them, and L13 never does.

## 7. Functional requirements

| ID | Feature | Requirement |
| --- | --- | --- |
| FR-01 | Map | Full-screen MapLibre map, initial view fits Toronto + Mississauga. Pan, pinch/scroll zoom, keyboard pan (arrows) and zoom (+/−). Min zoom shows the whole GTA; max zoom 16. Areas outside the two cities are greyed and not clickable. |
| FR-02 | Default layer | First load colours the map by Schools. A returning visitor gets their last layer and priorities (stored in localStorage; works without it). |
| FR-03 | Welcome card | Shown on first visit only (or via a "Set priorities" button). Lists the 6 priority chips, "Show me" (enabled once 1+ chip is picked) and "Skip". Never blocks pan or zoom; closes on Esc, Skip, or tapping the map. |
| FR-04 | Priorities panel | Collapsible panel with the chosen chips and a 0–3 slider each. Changes recolour the map within 200 ms. "Clear" returns to the default layer. |
| FR-05 | Layer dock | Bottom row of layer cards (icon, name, mini 5-colour legend). Click/tap selects; swipe scrolls on mobile; left/right arrows move when the dock has focus. Active card is highlighted. My match card appears only when priorities are set. |
| FR-06 | Legend | Shows the active layer's 5 classes with value ranges and units, the city note ("Ranked within each city"), data year and the caveat line. Grey = no data, hatching = low confidence. |
| FR-07 | Overlays | Toggle chips above the dock. Phase 1: Future transit. Overlays draw on top of any layer and appear in the legend when on. |
| FR-08 | Hover tooltip (desktop) | On hover: area name, unit, active layer value with units, match score if set, and top 3 facts. Appears within 100 ms; follows the pointer. |
| FR-09 | Tap preview (mobile) | First tap shows the tooltip content in the bottom sheet's peek state; second tap or swipe up opens the full panel. |
| FR-10 | Area panel | Right side on desktop (400 px), bottom sheet on mobile. Sections: header (name, city, unit, population, match score), Safety, Schools, Getting around, People, Homes, Costs, Sources. Each metric shows value, city median, year and source link. Close with ×, Esc or by clicking another area. |
| FR-11 | Nearby block | When opened from a search pin: 3 nearest elementary and 2 nearest secondary schools (both public boards and both Catholic boards), straight-line distance, EQAO summary, link to the board's address lookup with the text "Confirm your designated school with the board". Nearest rapid transit station and distance. |
| FR-12 | Search | Address, postal code or area name. Suggestions after 3 characters, debounced 250 ms, max 6 results, restricted to the two cities. Selecting flies to the result and opens its panel. Area names are matched by the API from the database; addresses go to the geocoder through the API (\`GET /search\`), which caches results and never logs queries. |
| FR-13 | Compare | "+ Compare" on tooltip and panel adds to a tray (max 3; a 4th asks to replace one). Compare view: side-by-side table, one row per metric, units and years in the row label, better value highlighted. Mixed-city comparisons show raw values only and a banner explaining why. |
| FR-14 | Cost calculator | Inputs: price, city (auto from area), first-time buyer (checkbox). Outputs: Ontario land transfer tax, Toronto municipal land transfer tax (Toronto only), first-time buyer rebates, estimated annual property tax. Rates and brackets come from a versioned config file with source links and an "as of" date. |
| FR-15 | Prices link | Costs section links to the TRREB district price table for that area, labelled "Recent prices (TRREB, opens in new tab)". No TRREB figures are shown on the site in Phase 1. |
| FR-16 | Sources page | Lists every dataset: name, publisher, licence, link, unit, period covered, last refreshed date, known limits. Linked from the legend, every panel section and the footer. |
| FR-17 | Methodology page | Plain-language explanation of units, rates, percentiles, My match, low confidence and the ethnocultural policy. |
| FR-18 | Area pages | One pre-rendered page per `tor_nbhd` and `mis_area`, at /toronto/{slug} and /mississauga/{slug}. Same content as the panel, plus the map opened on that area. Title and meta description per area. |
| FR-19 | Share links | The URL always reflects state: map centre and zoom, layer, overlays, priorities and weights, selected area, compare list. "Share" copies the URL (uses the native share sheet on mobile). Opening a shared URL restores the exact view. |
| FR-20 | Report a problem | Link in each panel opens a short form (metric, area auto-filled, comment, optional email). Submits to \`POST /reports\` (stored in Postgres; daily email digest to the owner); no account needed. |
| FR-21 | About and disclaimer | Footer links: About, Methodology, Sources, Privacy, Disclaimer. Disclaimer: information only, not real estate, legal or financial advice; check with official sources before deciding. |
| FR-22 | Light and dark mode | Follows the system setting with a manual toggle. Map colour ramps have tested light and dark versions. |

## 8. UI specification

### Layout by screen size

| Breakpoint | Layout |
| --- | --- |
| Desktop (1024 px+) | Map full screen. Top bar: logo, search (centre, 480 px), Set priorities, Share, theme toggle. Left: collapsible priorities panel (320 px). Right: area panel (400 px), pushes nothing, overlays the map. Bottom: layer dock (cards 120 × 72 px) with overlay chips above it. Compare tray above the dock when it has items. |
| Tablet (768–1023 px) | As desktop, but the area panel is 360 px and the priorities panel becomes a drawer. |
| Mobile (under 768 px) | Map full screen. Top: search bar with a menu button. Bottom: layer chips (horizontal scroll) above a bottom sheet with 3 states: hidden, peek (tooltip content, 30% height), full (90% height). Compare opens as a full-screen sheet. |

### Visual style

- Neutral grey basemap with muted labels so data colours stand out; labels drawn above the data layer.
- One accent colour for interactive elements; data uses sequential colour-blind-safe ramps (5 steps). No red/green pairs.
- Area fill 70% opacity; selected area gets a 3 px accent outline; hovered area a 2 px outline.
- Type: Inter or system font; 15 px body, 13 px secondary, 12 px minimum anywhere.
- Corners 8 px, cards with subtle borders, no heavy shadows.

### Component states

| Component | Loading | Empty / no data | Error |
| --- | --- | --- | --- |
| Map | Basemap appears first; data layer fades in; skeleton dock | — | "Map couldn't load. Retry" with a static fallback image |
| Layer data | Dock card shows a spinner; previous layer stays visible | Areas grey, legend says "No data for this area" | Toast "Couldn't load Safety data. Retry"; other layers still work |
| Area panel | Header shows immediately from tile data; sections load with skeletons | Section shows "Not available for this area" plus the reason (for example "Toronto only") | Section shows "Couldn't load" with retry |
| Search | Spinner in the field | "No results in Toronto or Mississauga" + tip to try a postal code | "Search is unavailable. You can still browse the map." |
| Calculator | — | Prompt: "Enter a price to estimate costs" | Invalid input message inline |

### Copy rules

- Neutral and factual: "18.4 major crimes per 1,000 residents (Toronto median 9.1)", never "dangerous" or "bad area".
- Every number has units and a year; percentages say "of households" or "of residents".
- Scores always say what they are: "Match 78 / 100, ranked within Toronto".
- Plain Canadian English; avoid jargon (say "census tract" once with a tooltip, then use it).

### Accessibility

- WCAG 2.2 AA. All controls reachable by keyboard; visible focus rings.
- Every map colouring has a list alternative: "View as table" in the legend shows all areas sorted by the active metric.
- Panel content is real HTML text (screen-reader friendly), not drawn in the map canvas.
- Respects reduced-motion: no fly-to animations, instant transitions.

## 9. Edge cases

| ID | Situation | Expected behaviour |
| --- | --- | --- |
| **Geography** |  |  |
| E-01 | Address on a boundary line between two areas | Point-in-polygon picks one; the panel notes "Near the border with {other area}" and links to it. |
| E-02 | Address outside Toronto and Mississauga (e.g. Brampton) | Pin drops; panel says "We don't cover Brampton yet" with province-wide facts only (nearest schools). |
| E-03 | Areas with almost no residents (airport, industrial, Downtown core, Square One) | `low_confidence`; per-resident crime hidden behind a note "Few residents live here, so per-resident rates are misleading"; counts shown instead. |
| E-04 | Census tract crosses a Toronto neighbourhood line | Doesn't happen: Toronto neighbourhoods are built from tracts. For Mississauga groupings, a tract belongs to exactly one area by design. |
| E-05 | Toronto neighbourhood numbering (158 areas numbered up to 174) | Use the City's IDs as given; never assume they are 1–158. |
| E-06 | Water, parks, hydro corridors | Clipped out of area shapes for display; no data shown on water. |
| **Data** |  |  |
| E-07 | Source value suppressed (small school, small tract) | `suppressed`; grey fill; panel says "Hidden by the source to protect privacy". Never shown as 0. |
| E-08 | Source reports 0 that may be rounding | Display as "0 or near 0 (rounded by source)" where the source documents rounding. |
| E-09 | Refresh fails or source URL changes | Keep last good data; mark layer `stale`; legend shows "Last updated {date}"; pipeline alerts the maintainer. |
| E-10 | New data breaks a validation check (row count drops 20%+, nulls double, values out of range) | Pipeline stops publishing that layer; keeps last good version; alerts. |
| E-11 | Neighbourhood boundaries change (as Toronto did in 2022) | Boundaries are versioned; trend charts only compare periods on the same boundary version. |
| E-12 | Crime point offset to nearest intersection | Hex aggregation only; never show individual incident dots. |
| E-13 | School closes, moves or opens | Provincial file refresh updates points; closed schools are removed; new schools show "No results yet". |
| E-14 | A dataset is withdrawn or its licence changes | Layer can be switched off by config without a code release; Sources page notes the removal. |
| **Scoring** |  |  |
| E-15 | User picks only priorities with no data in Mississauga | Mississauga areas grey with "Not enough data"; banner explains which priority is missing there. |
| E-16 | All weights set to 0 | Treated as no priorities; returns to the last single layer. |
| E-17 | Comparing a Toronto area with a Mississauga area | Raw values only; banner: "Scores are ranked within each city, so they aren't shown when comparing across cities." |
| **Search** |  |  |
| E-18 | Postal code only (e.g. M4M 1A1) | Geocode to its approximate centre; panel says "Approximate location from postal code". |
| E-19 | Ambiguous name ("Downtown", "Erin Mills" also a street) | Show area matches first, then addresses, labelled by type. |
| E-20 | Geocoder rate-limited or down | Area-name search still works locally; message for addresses. |
| E-21 | Unit numbers, PO boxes, rural routes | Strip unit; geocode the building; PO boxes return "Not a physical address". |
| **Calculator** |  |  |
| E-22 | Property tax from purchase price | Ontario taxes use MPAC assessed values, and the last province-wide reassessment used a January 1, 2016 valuation date, so assessed values are usually well below today's prices. The calculator offers "Enter assessed value if you know it"; with price only, it labels the result "Upper estimate based on price". |
| E-23 | Price below $1 or over $50M, non-numeric | Inline validation; no calculation. |
| E-24 | Tax rates for a new year not yet published | Use last published year's rates and label them with the year. |
| E-25 | Toronto graduated land transfer tax rates for high-value homes | Brackets come from config, verified against the City page at each release. |
| **App** |  |  |
| E-26 | Shared URL from an older version (layer renamed or removed) | Unknown params are ignored; a toast says "Some settings from this link are no longer available". |
| E-27 | localStorage blocked (private mode, Safari limits) | App works with defaults; nothing breaks. |
| E-28 | WebGL unavailable or very old device | Fallback page: area list with search and the same panel content, no map. |
| E-29 | Slow connection | Basemap and current layer first; other layers load on demand; total first load under 1.5 MB. |
| E-30 | User zooms far out to the whole province | Data layers hidden beyond the GTA; prompt "Zoom in to Toronto or Mississauga". |
| E-31 | Report-a-problem spam | Honeypot field + rate limit per IP at the form service; no captcha in Phase 1. |
| **Content and policy** |  |  |
| E-32 | Request to rank or filter by ethnicity or religion | Not supported by design; Methodology page explains why. |
| E-33 | A resident or group objects to an area's crime display | Correction process: check the source, fix any error within 14 days, otherwise reply with methodology. Data stays if it is correct. |
| E-34 | A source owner asks for removal or different attribution | Comply within 7 days; layer toggle by config (E-14). |

## 10. Data pipeline

A TypeScript pipeline (Node 22), running as one-off jobs in the \`app\` image with PostGIS doing the spatial work, turns raw government files into database rows, tiles and area pages. The site never calls a government API at runtime.

### Stages

1. **Fetch:** download each source into `raw/{source}/{date}/`, keeping the original file and an HTTP metadata record (URL, date, checksum).
2. **Validate:** schema check (expected columns and types), row count vs last run (±20% triggers a stop), null rate, value ranges, and geometry validity.
3. **Normalize:** reproject to WGS84, standardize IDs (CT UIDs, City neighbourhood codes), clean names.
4. **Join and aggregate:** point-in-polygon for incidents and schools; H3 indexing for hexes; census joins on CT UID; roll-ups to `tor_nbhd` and `mis_area`.
5. **Compute:** rates, 3-year averages, percentiles per city, quantile breaks, status flags, chip scores inputs.
6. **Build:** PMTiles (boundaries with metrics baked in), one JSON per area, school GeoJSON, layer config, sources manifest, area pages.
7. **Publish:** write tiles and area pages to `tiles/v{YYYYMMDD}/` and metrics to `area_metrics` under the new version, marked `staged`; approval sets it `live` in `data_versions`. Rollback = mark the previous version `live` again.
8. **Report:** a run summary (what changed, row counts, failures) stored with the version in \`data\_versions\` and emailed to the owner.

### Schedules

| Source group | Refresh |
| --- | --- |
| TPS crime and collisions | Weekly (Monday 03:00 ET) |
| GTFS (TTC, MiWay, GO) | Weekly |
| OpenStreetMap extract (groceries, clinics, parks fallback, libraries, highways, rail, on-ramps) | Monthly |
| Building permits (Toronto, Mississauga) | Monthly |
| Licensed child care (Ontario) | Monthly |
| Hospitals and health services (Ontario), city parks and facilities | Monthly check |
| Metrolinx future network | Monthly check; manual publish |
| Ontario school file | Monthly check for a new year; manual publish |
| CMHC rents | Yearly (after the fall rental market release) |
| ISED broadband | Quarterly check |
| Flood plain layers (TRCA, Credit Valley Conservation) | Quarterly check; versioned when changed |
| Heat exposure (Landsat summer composite) | Yearly, each autumn |
| Airport noise contours | One-time trace; re-check yearly |
| Peel annual statistical report | Yearly, manual entry from the PDF with a second-person check |
| Census 2021 → 2026 | One-time load; 2026 topics as released (see below) |
| Tax and land transfer rates | Each January and on announcements; manual config update |
| Boundaries | Monthly check; versioned when changed |

### Provenance

Every metric in every area record carries `source` and `year`. The sources manifest maps source IDs to publisher, URL, licence, retrieved date and checksum. The Sources page is generated from it, so it can't drift from the data.

### Census 2026 transition

Phase 1 launches on 2021 Census data. The pipeline must swap in 2026 data topic by topic as Statistics Canada releases it through 2027, without a code release.

| 2026 release | Topics that affect this site | Layers updated |
| --- | --- | --- |
| Nov 18, 2026 | Geographic and reference products (2026 census tract boundaries) | Boundary version `ct_2026` prepared, not yet live |
| Feb 10, 2027 | Population and dwelling counts | L06 Density, population in panels |
| May 5, 2027 | Age, gender, sex at birth; type of dwellings | Age in panels, L10 Housing type |
| Jul 14, 2027 | Families, households, marital status; income | L07 Families, L08 Income |
| Sep 8, 2027 | Language; housing | L13 languages, L11 Owners vs renters, L09 Home values, L12 Affordability |
| Later 2027 releases | Remaining topics, including immigration and ethnocultural content | L13 origins |

**Rules:**

- **Census year per metric.** Each metric keeps its own `year`; an area panel may show 2026 population next to 2021 income, each labelled.
- **Never mix years inside one metric.** A layer switches to 2026 only when that topic is out for every area in both cities.
- **Boundary changes.** 2026 census tracts can be split or redrawn from 2021. The pipeline loads StatCan's 2021–2026 tract correspondence; trend comparisons use only tracts marked unchanged, and others show "Boundary changed since 2021".
- **Toronto neighbourhood profiles.** The City republishes its 158-neighbourhood profiles after StatCan's releases (timing set by the City). Until then, Toronto neighbourhood values for 2026 are rolled up from 2026 tracts and labelled "computed from census tracts".
- **2021 kept for trends.** 2021 values stay in the area records so the panel can show change ("Population +6% since 2021").
- **Release watch.** A monthly pipeline job checks StatCan's release page. When a topic lands, the pipeline downloads it and rebuilds the affected layers into a staging version automatically; no code or prompt changes are needed. Going live is one manual approval click, so odd numbers or boundary problems can be caught first. Auto-publish can be enabled by config.

## 11. Non-functional requirements

| Area | Requirement |
| --- | --- |
| Performance | First map render under 2.5 s on 4G mid-range Android; JS under 300 KB gzipped; first load under 1.5 MB; layer switch under 300 ms once loaded; Lighthouse performance 90+ on mobile. |
| Browsers | Last 2 versions of Chrome, Safari (macOS and iOS), Firefox, Edge. WebGL required for the map; list fallback otherwise (E-28). |
| Availability | Static hosting on a CDN; target 99.9% monthly. Geocoder outage must not break browsing. |
| Accessibility | WCAG 2.2 AA (section 8). |
| Privacy | No accounts, no cookies, no ad trackers. Cookieless analytics only. Searched addresses are not logged or sent to analytics; only the geocoder sees them, and the geocoder's privacy terms are linked on the Privacy page. URLs contain map coordinates, not addresses. |
| Security | Static site; strict Content-Security-Policy; no secrets in the client; dependencies scanned weekly; report form protected by honeypot and rate limit. |
| SEO | Pre-rendered area pages with titles, meta descriptions, sitemap, Open Graph images per area. |
| Cost | Runs on the owner's existing server; no recurring hosting cost. Alert if any external free tier (geocoder, form service) is exceeded. |
| Maintainability | Layer catalogue, rates and copy in config files; adding a layer doesn't need UI code changes beyond its icon. |
| Language | English in Phase 1; all copy in a strings file so French can be added. |

### Hosting and basemap

**Decision: Docker Compose on the owner's own server, using the harness layout (3 containers).** A fresh clone starts with only `docker compose up`.

| Container | Image | Role |
| --- | --- | --- |
| `db` | `postgis/postgis:16` (Postgres 16 + PostGIS) | Data store and the pipeline's spatial engine; named volume; not exposed outside the Compose network in production |
| `app` | Node 22 (multi-stage, non-root), plus GDAL and tippecanoe in the image | Fastify API on :3000; runs migrations on startup; also the image used for pipeline jobs |
| `web` | `nginx:alpine` | Serves the React build, `/tiles/*.pmtiles` (range requests) and pre-rendered area pages; proxies `/api/*` to `app`, so no CORS; published on :8080 |

**Pipeline jobs** are not a long-running container: host cron (`config/schedule.cron`) runs `docker compose run --rm app node dist/pipeline/run.js <job>`. Each job loads into PostGIS staging tables, computes metrics for a new version, writes tiles and pages into a new `v{YYYYMMDD}` folder on the shared `tiles` volume, and marks the version `staged`. `make approve VERSION=...` (or auto-approve for non-census jobs, by config) flips it to `live`; the API and `web` read the live version without restarting.

**HTTPS:** the server's existing reverse proxy (or a Caddy/Traefik in front of the stack) terminates TLS for atlas.zilpelwar.com and forwards to `web` on :8080.

**Volumes:** `pgdata` (database), `tiles` (versioned tiles and area pages, last 5 versions kept), `raw` (downloaded source files).

**Optional:** Cloudflare DNS in proxy mode in front of the server, for free caching and to absorb traffic spikes; the server then only serves cache misses.

**Server sizing (estimate):** 2 vCPU, 4 GB RAM, 40 GB disk for Phase 1; Postgres/PostGIS plus pipeline jobs; spatial joins and satellite heat processing are the heaviest step.

**Basemap:** OpenFreeMap (OpenStreetMap-based) loaded from its public servers and drawn with MapLibre; the project serves only its own data layer. Self-hosting the basemap is possible later as another container.

**Monitoring:** an uptime check on the site and `/api/health`, plus an alert when the live data version is older than expected; the pipeline emails a run report and alerts on failure (section 10).

## 12. Legal, licensing and content policy

### Licences and attribution

| Source | Licence / terms | Attribution required |
| --- | --- | --- |
| City of Toronto, TPS, TTC | Open Government Licence – Toronto (TPS data under Open Government Licence – Ontario) | Yes, on Sources page and map footer |
| Ontario (schools, health, child care) | Open Government Licence – Ontario | Yes |
| Statistics Canada (census, recreation facilities) | Statistics Canada Open Licence | Yes, plus "adapted from Statistics Canada" wording |
| City of Mississauga, MiWay | City terms of use (verify before launch) | Yes |
| Metrolinx (GO GTFS, future network) | Open Government Licence – Ontario – Metrolinx; GTFS download under the Metrolinx Access and Use Agreement | Yes |
| TRCA flood plain | TRCA open data terms (verify before launch) | Yes |
| Credit Valley Conservation | CVC Open Data Licence v1.0 | Yes, with its required statement; no implied endorsement |
| CMHC rents | CMHC data licence terms | Yes |
| ISED broadband | Open Government Licence – Canada | Yes |
| Landsat (USGS) | Public domain (US Government work) | Credit as a courtesy |
| Pearson / Transport Canada noise contours | Published maps; terms to confirm | Yes |
| Peel Regional Police reports | Public reports; terms to confirm | Yes |
| OpenStreetMap (basemap, amenities, highways, rail) | ODbL | "© OpenStreetMap contributors" on the map |

### Content policy

1. No score, filter or map colouring based on ethnicity, religion, or any other protected characteristic. Population-group data appears only as descriptive panel text.
2. No individual crime incidents shown; aggregates only.
3. No language that labels areas ("bad", "dangerous", "up-and-coming").
4. No scraped listings or prices; no MPAC data; no TRREB numbers without written permission.
5. Disclaimer on every panel footer: "Information only. Not real estate, legal or financial advice. Verify with official sources."
6. No implied endorsement by any government body.

**Non-commercial use:** keeping the site free removes the blocker on terms that ban commercial use (such as Halton police's crime map terms), but those terms still need checking before use. It does not unlock TRREB sold prices or MPAC data: those stay proprietary whether or not the site charges. CMHC data is used under CMHC's own licence; attribute it like the others.

**OpenStreetMap data (amenities, highways, rail, basemap):** licensed under the Open Database License (ODbL). Requirements: credit "© OpenStreetMap contributors" visibly on the map and on the Sources page; if the site publishes a derived database built from OSM (for example the amenity counts as a download), that database must be offered under ODbL too. Displaying computed values on the map is fine with attribution.

This section is not legal advice. Before monetizing or marketing to agents, get a short review of the human-rights framing and the licence terms.

## 13. Analytics and acceptance criteria

### Events tracked (cookieless, no addresses)

`map_loaded` (time to render), `priorities_set` (chips, not weights), `welcome_skipped`, `layer_selected`, `overlay_toggled`, `area_opened` (area ID, source: click/search/link), `compare_opened` (count), `calculator_used` (no price), `share_clicked`, `sources_opened`, `problem_reported`.

### Acceptance criteria for Phase 1

- [ ] AC-01: A new visitor on mobile sees a coloured map in under 2.5 s on throttled 4G.
- [ ] AC-02: Picking 2 priorities recolours the map and shows "Match N / 100, ranked within {city}" in tooltips.
- [ ] AC-03: Every metric in every panel shows value, unit, year and a working source link.
- [ ] AC-04: Searching 20 test addresses (10 per city, including boundary and postal-code-only cases) opens the right area.
- [ ] AC-05: Mississauga crime displays only at police-division level at every zoom.
- [ ] AC-06: Suppressed values never display as 0 (checked against 10 known suppressed schools/tracts).
- [ ] AC-07: Compare with a Toronto and a Mississauga area shows raw values only, with the banner.
- [ ] AC-08: Calculator outputs match hand-calculated values for 6 test prices across both cities, first-time buyer on and off.
- [ ] AC-09: A shared URL reopens the same layer, priorities, selection and compare list in another browser.
- [ ] AC-10: Keyboard-only user can search, pick a layer, open a panel and compare.
- [ ] AC-11: Axe accessibility scan shows no serious or critical issues.
- [ ] AC-12: Breaking a source URL in the pipeline keeps the last good data live and sends an alert.
- [ ] AC-13: Area pages exist for every Toronto neighbourhood and Mississauga area and appear in the sitemap.
- [ ] AC-14: No population-group data appears in any map colouring, score, filter or URL parameter.
- [ ] AC-15: Every API endpoint in section 15 matches `docs/API.md` and has tests for happy path, validation (400), not found (404) and rate limit (429).
- [ ] AC-16: `GET /nearby` returns the correct nearest school, hospital, grocery, park and rapid transit station for 10 hand-checked addresses.
- [ ] AC-17: Flood: 5 addresses known to be inside the regulatory flood plain say "inside"; Mississauga areas without a flood layer say "Flood map not available here", never "outside".
- [ ] AC-18: Airport noise zone overlay matches the Pearson contour map within one block at 5 checked points.
- [ ] AC-19: Heat exposure panel names the satellite years used and labels values as surface temperature.
- [ ] AC-20: Running each pipeline job twice in a row produces identical output, and a failed job leaves the live version unchanged.
- [ ] AC-21: `docker compose up` on a fresh clone starts `db`, `app` and `web`, and the site works with fixture data (`make fresh-clone`).
- [ ] AC-22: A report submitted through Report a problem is stored, appears in the owner's daily digest, and the form rejects the honeypot and over-limit submissions.

## 14. Decisions

All decisions below were accepted as recommended on December 5, 2026. Hosting is also decided: Docker on the owner's own server (section 11).

**Stack decisions (December 5, 2026), overriding earlier entries where they conflict:**

- D-09 Stack: the `agent-harness` stack and workflow, unchanged (section 15).
- D-10 Containers: harness default, `db` + `app` + `web` with Docker Compose. Replaces the earlier single-container decision.
- D-11 Database: keep Postgres 16 with PostGIS.
- D-12 Pipeline: TypeScript with PostGIS SQL, GDAL and tippecanoe. Replaces the Python pipeline.
- D-05 update: the geocoder is called by the API (`GET /search`), not the browser.
- D-06 update: Report a problem is an API endpoint storing to Postgres, not a form service.

| ID | Decision | Options | Decision |
| --- | --- | --- | --- |
| D-01 | Product name and address | GTA Atlas, NeighbourPulse, Nabe, BlockWise, Atlas | GTA Atlas, at atlas.zilpelwar.com |
| D-02 | Mississauga area unit | City character areas, Peel named neighbourhoods, or census tracts only | Character areas, if their boundaries are downloadable; otherwise named tract groups |
| D-03 | Default layer on first load | Schools, Safety, Transit | Schools (least stigmatizing, high interest) |
| D-04 | Ship languages and origins (L13) in Phase 1 | Panel text in Phase 1, or defer | Panel text only, as specified |
| D-05 | Geocoder | Self-hosted Photon, hosted Nominatim, or a paid API with a free tier | Hosted free tier at launch; switch if limits are hit |
| D-06 | Report-a-problem backend | Email form service vs GitHub issue via a serverless function | Form service (no code) |
| D-07 | Priority chip set | The 6 in section 6, or add "Near parks" in Phase 2 | Keep 6 for Phase 1 |
| D-08 | Mississauga safety without area data | Show police divisions (coarse), or hide Safety in Mississauga until the Peel request returns | Show divisions with the caveat; never score them |

## 15. Technical specification

The app is built with the **`agent-harness`** stack and workflow, unchanged. The harness's own files (rules, commands, design system) are installed into the project as they are; anything this app adds beyond the harness stack table is logged in `docs/DECISIONS.md`, as the harness requires.

### How this spec feeds the harness

1. This spec becomes the project's `SPEC.md`.
2. `/spec-to-plan` turns it into `docs/API.md` (the endpoint contract below), `docs/SCREENS.md` (map, area page, compare, sources, methodology), `docs/PLAN.md` (slices) and `docs/DECISIONS.md`.
3. `/scaffold` creates the API, Postgres and `web/` skeleton; then `/slice` per API resource, `/ui-slice` per screen, then `/edge-cases`, `/security-review`, `/load-test`, `/redteam`, `/docs`, `/ship`.
4. The harness treats the data pipeline as the "Data pipeline" app type: idempotency, schema and backfill rules, and fixture datasets with expected outputs in `make check`.

### Stack

| Part | Choice | Source |
| --- | --- | --- |
| Runtime | Node.js 22 + TypeScript (strict) | Harness |
| API | Fastify 5, zod + `fastify-type-provider-zod`, `@fastify/helmet`, `@fastify/rate-limit`, `@fastify/cors`, pino logging | Harness |
| Database | PostgreSQL 16, `pg` driver, raw parameterized SQL, plain `.sql` migrations applied on startup | Harness |
| Spatial | **PostGIS** extension on Postgres 16 (spatial joins, nearest-neighbour, area-in-flood-plain) | Addition, logged |
| Pipeline | TypeScript in the same repo; Node's built-in `fetch`; zod to validate parsed rows; `csv-parse`, `exceljs` (school XLSX); `h3-js` (hexes) | Addition, logged |
| Pipeline CLI tools | GDAL (`ogr2ogr` to load shapefiles/GeoJSON into PostGIS; raster tools for Landsat heat), tippecanoe (writes `.pmtiles`) | Addition, logged |
| Web | React 19 + Vite + TypeScript (strict), React Router, TanStack Query, zod for forms | Harness |
| Styling | Tailwind + the harness design system (tokens, preset, component kit), Line Awesome icons via `react-icons/lia`, Inter 400/500 | Harness |
| Map | `maplibre-gl` + `pmtiles` | Addition, logged |
| Charts (panel) | Small SVG components using the design system's `SERIES_COLORS`; no chart library | Harness design rules |
| Tests | Vitest (API via `app.inject()` against real Postgres; pipeline golden files), Testing Library, Playwright + `@axe-core/playwright`, k6 | Harness |
| Lint / format | ESLint (typescript-eslint) + Prettier | Harness |
| Runtime packaging | Docker Compose: `db`, `app`, `web` (section 11) | Harness |

### Repository layout (harness structure plus pipeline)

```
src/
  app.ts  server.ts  config.ts
  db/pool.ts  db/migrate.ts
  plugins/              auth (admin CLI only), error-handler, rate-limit, request-id
  modules/
    meta/               GET /meta
    areas/              GET /areas/:id, GET /areas?ids=
    search/             GET /search (areas + geocoder proxy with cache)
    nearby/             GET /nearby
    reports/            POST /reports
  lib/errors.ts
pipeline/
  sources/<source>.ts   fetch + parse + zod-validate one source
  load/                 ogr2ogr / COPY into PostGIS staging tables
  transforms/*.sql      joins, rates, percentiles, classes (raw SQL)
  build/                area JSON, tiles (tippecanoe), area pages, manifest
  run.ts                job entry: `node dist/pipeline/run.js <job>`
  approve.ts            CLI: promote a staged version to live
migrations/             001_init.sql (pgcrypto, postgis), then additive files
test/                   API tests + test/pipeline/ golden-file tests + test/human/ (owner's tests)
fixtures/               small source extracts for tests and local dev
load/                   k6 scripts (search, areas, nearby)
web/                    React app (harness frontend profile)
docs/                   API.md, SCREENS.md, PLAN.md, DECISIONS.md, ARCHITECTURE.md
```

### API contract (becomes `docs/API.md`)

All responses use the harness error shape. No user accounts; the public API is read-only except reports.

| Method + path | Purpose | Notes |
| --- | --- | --- |
| `GET /health` | Liveness + DB check | Harness standard |
| `GET /meta` | Live data version, built date, census years per topic, layer config, sources manifest | Cached; changes only when a version goes live |
| `GET /areas/:id` | Full panel data for one area (section 4 schema) | 404 for unknown id; 400 for malformed id |
| `GET /areas?ids=a,b,c` | Compare data, max 3 ids | 400 if more than 3 or mixed units |
| `GET /search?q=` | Area names (local) then addresses (geocoder via server) | Min 3 chars, max 6 results, bounded to Toronto + Mississauga; geocoder results cached in Postgres; rate-limited per IP; queries not logged |
| `GET /nearby?lat=&lng=` | Nearest schools, hospital, grocery, park, library, community centre, child care, rapid transit, highway on-ramp; flood and noise flags; area id containing the point | PostGIS nearest-neighbour; 400 if outside the coverage box |
| `POST /reports` | Report a problem | zod-validated (area id, metric, comment up to 1,000 chars, optional email), honeypot field, rate-limited; stored in Postgres; owner gets a daily email digest |

Static files (not API): `web/` build, `/tiles/v{YYYYMMDD}/*.pmtiles`, and pre-rendered area pages `/toronto/{slug}`, `/mississauga/{slug}`, all served by the `web` container. Approving a data version is a server CLI command (`make approve VERSION=...`), not an HTTP endpoint, so there is no admin login to attack.

### Data model (PostGIS)

| Table | Holds |
| --- | --- |
| `data_versions` | version, built\_at, status (`staged`, `live`, `retired`), census years per topic, validation report |
| `areas` | id, unit, city, name, slug, parent id, geometry, boundary version |
| `area_metrics` | area id, version, metric id, value, city percentile, class, status, year, source id |
| `pois` | type (school, hospital, grocery, park, library, community centre, child care, station, on-ramp, permit), name, source id, attributes (JSON), point geometry |
| `overlays` | type (flood, airport noise, future transit, road/rail band), geometry, source id |
| `sources` | id, publisher, url, licence, last fetched, checksum, status |
| `geocode_cache` | normalized query hash, results, fetched\_at (no IP stored) |
| `reports` | area id, metric, comment, optional email, created\_at, status |

Pipeline staging tables are dropped and rebuilt each run (idempotent); `area_metrics` rows are tied to a version, so switching versions is one update to `data_versions`.

### Tile specification

| Tileset | Zoom range | Feature ID | Properties |
| --- | --- | --- | --- |
| areas: `tor_nbhd`, `mis_area`, `peel_div` | 8–13 | numeric area ID | name, city, status flags, per-layer class index (`c_l01`…), per-layer city percentile (`p_l01`…) |
| areas: `ct` | 10–14 | numeric CT UID | same as above |
| areas: `hex` | 12–15 | H3 index | crime and collision counts and classes |
| overlays | 9–15 | — | type, label |
| heat grid | 11–15 | — | °C difference from city mean, class |
| points | 12–16 | stable source ID | type, name, key value (e.g. EQAO %) |

Rules: geometries simplified per zoom by tippecanoe; numbers rounded to the precision shown in the UI; size budget (estimate) areas under 30 MB, heat under 50 MB, points under 15 MB. Raw values live in the area JSON, not in tiles.

### Front-end architecture

- **Harness frontend structure:** `src/api/client.ts` is the only `fetch`; `src/api/types.ts` copied from `docs/API.md`; one TanStack Query hook per endpoint in `src/hooks/`; pages per `docs/SCREENS.md`; the design-system kit in `src/components/ui/`.
- **Map styling is data-driven:** colours come from the precomputed class index in the tiles, so switching layers changes only the paint property, never downloads new geometry.
- **My match is computed on the map in the browser:** layer percentiles are in the tiles, so the weighted average is a MapLibre style expression rebuilt when weights change. No API call; instant recolour.
- **Hover and selection** use MapLibre feature-state by feature ID.
- **URL state** lives in React Router search params (map view, layer, overlays, priorities, selection, compare), versioned with `v=1` so old links degrade gracefully (E-26). No separate state library.
- **Panel data** comes from `GET /areas/:id` through TanStack Query (cached per session).
- **Map colour ramps:** 5-step sequential ramps, colour-blind safe, defined in the project's copy of `src/design/tokens.ts` next to `SERIES_COLORS` (the harness copy is not edited). Choropleth colour is data, not decoration, so it doesn't count against the design system's one-accent rule.
- **Layout exception:** the map screen is full-bleed rather than inside `AppShell`; panels, dock, dialogs and the compare view use kit components (`Card`, `DataTable`, `Dialog`, `Chip`, `Skeleton*`, `EmptyState`, `Alert`, `ThemeToggle`). Logged in `docs/DECISIONS.md`.
- **Code splitting:** compare view, calculator and charts load only when opened.

### Config files

| File | Holds | Who edits |
| --- | --- | --- |
| `config/layers.yaml` | Layer catalogue (section 5 fields), dock order, chip definitions and weights; validated by zod at pipeline start | Owner; no code change to tune |
| `config/sources.yaml` | Source URLs, licence, refresh schedule, validation thresholds | Owner |
| `config/rates.yaml` | Property tax rates per city and year, land transfer tax brackets and rebates, with source links and as-of dates | Owner, each January and on announcements |
| `config/schedule.cron` | Host cron lines that run pipeline jobs | Owner |
| `web/src/strings.en.json` | All UI copy | Owner; ready for French |
| `.env` (from `.env.example`) | Ports, `DATABASE_URL`, geocoder URL, SMTP for alerts and report digests; every variable has a safe default except secrets | Owner, on the server |

## 16. Testing, CI/CD, security and operations

### Testing

| Level | Tool | What it covers |
| --- | --- | --- |
| API | Vitest + `app.inject()` against real Postgres (`app_test`) | Every endpoint: happy path with exact response shape, validation (400), not found (404), malformed id (400), rate limit (429); per the harness testing rule (no auth or ownership cases, since there are no accounts) |
| Pipeline transforms | Vitest on SQL transforms against PostGIS | Rates, percentiles, winsorizing, chip scores, status flags, low-confidence rules |
| Golden files (data pipeline) | Vitest snapshots from `fixtures/` | Fixed small extracts per source → expected area JSON and metrics; catches silent formula changes. Required by the harness's data-pipeline profile |
| Idempotency | Vitest | Running a job twice gives identical output; a failed run leaves the live version untouched |
| Spatial checks | Vitest | Known addresses land in the right area; every CT belongs to exactly one display area; nearest-POI results match hand-checked cases |
| Calculator | Vitest | Tax and land transfer tax outputs for the 6 test prices (AC-08) |
| Web components | Vitest + Testing Library | Loading, empty, error, success states for the panel, compare, search and calculator, with `client.ts` mocked |
| End-to-end | Playwright against the real API and DB | Flows A–D on desktop and 375 px mobile, screenshots to `.harness/screenshots/` |
| Accessibility | `@axe-core/playwright` | No serious or critical issues on every screen |
| Load | k6 (`make load`) | `/search`, `/areas/:id`, `/nearby` and static tiles under burst traffic; p95 targets in section 11 |
| Red team | `/redteam`, `make redteam` | Injection in search and report inputs, oversized payloads, rate-limit bypass, path traversal on tile and page URLs |
| Fresh clone | `make fresh-clone` | `docker compose up` alone starts db, app and web with fixture data |
| Owner's tests | `test/human/` | A few hand-written tests for rules easy to get wrong (within-city ranking, suppressed never shown as 0, L13 never scored); the agent can't edit them |

`make check` (lint, typecheck, API and pipeline tests, web tests, e2e + axe) is the definition of done, and the harness Stop hook blocks "done" while it fails.

### Environments

| Environment | Where | Data |
| --- | --- | --- |
| Local | `docker compose up --build`; `npm --prefix web run dev` for hot reload on :5173 | `fixtures/` loaded by `make seed` (a few neighbourhoods per city), so it runs offline and fast |
| Staging | Same images on the server under a second Compose project name and port, behind basic auth | Latest pipeline build before approval |
| Production | Compose project on the owner's server | Version marked `live` in `data_versions` |

### CI/CD (GitHub Actions)

1. **Build workflow (harness):** `/spec-to-plan` → `/scaffold` → `/slice` per API module → `/ui-slice` per screen → `/edge-cases` → `/security-review` → `/load-test` → `/redteam` → `/docs` → `/ship`. The agent never commits; the owner reviews each step's "Ready to commit" block and commits.
2. **On pull request (GitHub Actions):** run `make check` with a Postgres + PostGIS service container (`SKIP_E2E=0`), plus secret scan.
3. **On merge to `main`:** build the `app` and `web` images, tag with the commit SHA, push to GitHub Container Registry, deploy to staging.
4. **Promote to production:** a manual workflow that SSHes to the server and runs `docker compose pull && docker compose up -d` with the chosen tag. Migrations run on `app` startup (harness: additive only, advisory lock). Rollback = previous tag; migrations stay additive so old code still runs.
5. **Weekly:** Dependabot updates and a container image scan.

Secrets (registry token, SSH deploy key, SMTP credentials for alerts) live in GitHub Actions secrets and a server-side `.env` file with 600 permissions; never in the image.

### Security

- Harness non-negotiables apply: every SQL query parameterized; every input validated by zod with unknown fields stripped; one error shape with no stack traces or SQL errors; additive migrations only.
- API hardening from the harness stack: `@fastify/helmet` (CSP limited to self plus the basemap host), `@fastify/rate-limit` (stricter on `/search` and `/reports`), CORS off (the web container proxies `/api`), pino `redact` for anything sensitive; search queries and report emails are never logged.
- Containers run as non-root (`node` user, `nginx` unprivileged); only the `web` container's port is published to the proxy; Postgres is not exposed outside the Compose network in production.
- Server: SSH keys only, firewall allowing 22/80/443, automatic security updates.
- Pipeline fetches use a clear User-Agent with a contact email, timeouts, retries with backoff, and respect each source's terms and rate limits.
- The only stored user input is reports (comment, optional email). Reports older than 12 months are deleted.

### Operations

| Concern | Approach |
| --- | --- |
| Logs | pino JSON logs from `app`; nginx access logs without query strings; Docker log rotation (e.g. 10 MB × 5) |
| Alerts | Email on pipeline failure, validation stop, stale layer (older than 2× its schedule), disk over 80%, or `/health` failing |
| Uptime | External uptime monitor on the homepage and `/api/health` |
| Backups | Nightly `pg_dump` plus the `tiles/`, `pages/` and `raw/` volumes and `config/`, copied off the server; restore tested before launch. Target: restore within 2 hours, lose at most 1 day |
| Analytics | Hosted cookieless analytics (for example GoatCounter or Cloudflare Web Analytics) |
| Report a problem | `POST /reports` into Postgres; daily email digest to the owner |
| Harness improvement | Every manual step-in logged with `/intervention` into `docs/harness/INTERVENTIONS.md` |
| Required pages | Privacy policy, accessibility statement, disclaimer, sources, methodology |

### Definition of done for each feature

The harness definition of done (AGENTS.md) applies to every slice: `make check` green; UI screens handle loading, empty, error and success, pass axe, have a screenshot and pass the design-system checklist; endpoints tested per the testing rule; `docs/API.md` and `CHANGELOG.md` updated; no `.only`/`.skip`; reply starts with a review flag; the owner commits.

## 17. Glossary and change log

### Glossary

| Term | Meaning |
| --- | --- |
| Census tract (CT) | A StatCan area of roughly 2,500–8,000 people; the main building block for census layers |
| Social planning neighbourhood | One of Toronto's 158 official neighbourhoods, built from census tracts |
| Percentile (within city) | Where an area ranks among all areas in its own city, 0–100 |
| My match | The weighted score built from the priorities a user picks |
| EQAO | Ontario's provincial testing agency; source of school results |
| NEF 25+ | Airport noise planning zone where buyers of new homes must be notified |
| Regulatory flood plain | The area a conservation authority maps as flooded in its regulatory storm |
| PMTiles | A single-file format for map tiles, read over HTTP range requests |
| Low confidence | A value shown with hatching because the population or event count is too small |

### Change log

| Date | Change |
| --- | --- |
| 2026-12-05 | v1 spec created from the research tab; Phase 1 scope set (Toronto + Mississauga); commute times removed; amenity, noise, child care, permits, flood and heat layers moved into Phase 1; all decisions in section 14 accepted |
| 2026-12-05 | Stack set to `agent-harness`: Node 22 + TypeScript, Fastify, Postgres 16 + PostGIS, React 19 + Vite, harness design system; Docker Compose with `db`, `app`, `web`; TypeScript pipeline; API contract and data model added (section 15); testing, CI/CD, security and operations aligned with the harness (section 16); product named GTA Atlas, served at atlas.zilpelwar.com |
