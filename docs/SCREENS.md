# Screens

No login anywhere (SPEC.md §1). The map screen is full-bleed (D-117); content pages use `AppShell` + `PageShell`.

| Screen | Route | API calls | Status |
|---|---|---|---|
| Map | `/` (state in search params, `v=1`) | `GET /meta`, `GET /areas/:id`, `GET /areas?ids=`, `GET /search`, `GET /nearby`, `POST /reports` | todo |
| Area page | `/toronto/:slug`, `/mississauga/:slug`, `/brampton/:slug`, `/durham/:slug` | same as Map, opened on the area | done |
| Compare | sheet over the map (`compare=` param) | `GET /areas?ids=` | todo |
| Areas list (no-WebGL fallback, "View as table") | `/areas` | `GET /meta`, `GET /areas/:id` | todo |
| Sources | `/sources` | `GET /meta` | todo |
| Methodology | `/methodology` | `GET /meta` | todo |
| About, Privacy, Disclaimer, Accessibility | `/about`, `/privacy`, `/disclaimer`, `/accessibility` | none | todo |
| Not found | `*` | none | todo |

## Map

- **Lead:** the map, coloured by the active layer (Schools on first visit, D-03).
- **Primary action:** "Show me" on the welcome card; afterwards the search field.
- **What the user can do:** search (FR-12), pick priorities and weights (FR-03, FR-04), switch layers in the dock
  (FR-05), toggle overlays (FR-07), hover/tap areas (FR-08, FR-09), open the area panel (FR-10) with Nearby
  (FR-11), Costs (FR-14, FR-15) and Report a problem (FR-20), add up to 3 areas to compare (FR-13), share (FR-19),
  open the legend's "View as table" (§8 Accessibility), toggle the theme (FR-22).
- **Layout (D-177):** topic tabs (My match, Safety, Schools, Getting around, People, Homes, Parks and environment,
  More) above the chosen topic's layer cards; an "Overlays (n)" button opens the overlay list; the legend is compact
  (ramp, low/high, scope line) with "Details" for per-city breaks, keys, caveat, table and sources. A level chip
  under the top bar says which areas are drawn ("Showing districts · zoom in for neighbourhoods"). Below zoom 10 the
  map shows districts ranked across the GTA; clicking one zooms in (D-176). The area panel keeps a fixed section
  order and opens only the active layer's and on overlays' sections; the others show one headline figure.
- **Named points (D-182):** from zoom 12 the active layer's points (schools, child care centres, hospitals, ...) name
  themselves on hover or tap; from zoom 14 names are drawn beside them. Public schools are filled dots, private
  schools hollow rings. The panel's Schools section lists the schools in or near the area and the child care centres
  within 1 km by name (five, then "Show all"), the active layer's list first.
- **More points (D-184):** Hospitals also shows clinics and community health centres (smaller dots); Everyday
  amenities shows grocery stores, pharmacies and, from zoom 14, cafés and restaurants; Parks shows one dot per park.
- **Place card (D-183):** clicking a point (or a development application) opens a card on the map: kind, name, then
  the facts from `GET /places/:id`, address, hours, website and source. States: name at once with a skeleton while
  loading; "Couldn't load more details" on error; Escape or the close button closes it.
- **URL params (`v=1`):** `c=lng,lat,zoom`, `layer`, `ov` (comma list), `p` (chip:weight list), `a` (selected
  area), `cmp` (comma list), `pin=lat,lng`. Unknown params are ignored with a toast (E-26). No address ever goes in
  the URL; L13 never appears in any param (AC-14).
- **States:** loading (basemap first, data fades in, skeleton dock); layer error (toast with Retry, others still
  work); map error ("Map couldn't load. Retry", list fallback link); WebGL missing → `/areas` (E-28); zoomed out of
  the GTA → "Zoom in to Toronto or Mississauga" (E-30).
- **Area panel states:** header renders from the index at once; sections load with skeletons; "Not available for
  this area" with a reason; "Couldn't load" with Retry.
- **Search states:** spinner in field; "No results in Toronto or Mississauga" + postal code tip; "Search is
  unavailable. You can still browse the map."
- **Calculator form:** price (1 – 50,000,000, integer dollars), assessed value (optional, same limits),
  first-time buyer (checkbox). Inline errors (E-23). Empty prompt "Enter a price to estimate costs".
- **Report form:** metric (select from the panel's metrics, optional), comment (required, ≤ 1,000), email
  (optional), hidden honeypot. Success: "Thanks. We'll check this within 14 days."

## Area page

Same as Map with the panel open on the area and the map fitted to it. The pre-rendered HTML (D-115) is replaced
when the SPA starts. Unknown slug → not-found view with a link to the map.

## Compare

Side-by-side table, one row per metric with unit and year in the row label, better value marked with text
("Better") as well as weight, never colour alone. Mixed-city banner (E-17). Lead: the table. Primary action:
none (Close is secondary). Empty: "Add areas with + Compare".

## Areas list

Search box filtering by name, city filter, table of areas sorted by the selected layer's value. Each row opens the
area's details. Lead: the table. Used as "View as table" from the legend and as the no-WebGL fallback.

## Sources

Every dataset from `/meta.sources`: name, publisher, licence, link, unit, period, last refreshed, known limits.
OSM and StatCan attribution text. Lead: the source table.

## Methodology

Units, rates, percentiles within each city, My match formula and rules, low confidence, the ethnocultural
policy (E-32), census 2026 transition, data refresh schedule. Static copy plus the live census years.

## About, Privacy, Disclaimer, Accessibility

Static copy from `web/src/strings.en.json`. Privacy links the geocoder's privacy terms.
About also calls `GET /meta` for "Data updated <date>" (the live version's `built_at`, Toronto time, in the page
language; a skeleton line while loading, omitted on error) and credits "Made by Ankur Zilpelwar" linking to
zilpelwar.com. The content-page footer and the map menu carry the same credit (D-189).

## Map page HTML before JavaScript (D-189)

`web/index.html` carries the title, description, canonical URL, Open Graph and Twitter card tags (preview image
`/og.png`, 1200×630, shared with the pre-rendered area pages) and a `<noscript>` summary, so link previews and
crawlers that do not run JavaScript see real content.

## Language (Phase 2, D-138)

Every screen reads `?lang=fr` (else the saved choice, else English). The EN/FR switch sits in the map top bar
(desktop), the map menu (phone) and the content-page footer; it reloads the same URL in the other language.
`<html lang>` is `en-CA` or `fr-CA`. Layer names, legends, caveats and panel labels come from `/meta` `i18n.fr`.
