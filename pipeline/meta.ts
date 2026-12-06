/** The version manifest served by GET /meta (docs/API.md) and the metric catalogue used by area records. */
import type pg from 'pg';
import type { PipelineConfig } from './config.js';
import type { ScoreSummary } from './transforms.js';
import type { MetricCatalogue } from '../src/modules/areas/record.js';
import { CITIES, CITY_LABEL, MAIN_UNITS, type City } from '../src/lib/cities.js';

/**
 * ok: coloured for ≥ 90% of populated areas; partial: some areas only (e.g. flood maps cover part of Durham);
 * no_source: no source in this build covers the city; not_loaded: the source covers it but has no data in this
 * build (no live URL, or the download failed with no earlier file); not_offered: the spec does not promise it there.
 */
export type LayerAvailability = 'ok' | 'partial' | 'no_source' | 'not_loaded' | 'not_offered';

export interface SourceStatus {
  id: string;
  status: 'ok' | 'stale' | 'missing';
  last_refreshed: string | null;
  checksum: string | null;
  url: string;
  rows: number;
  error?: string;
}

/** Labels for metrics that are not the main metric of a layer (panel extras). */
const EXTRA_METRICS: Record<string, { label: string; unit: string; direction: 'higher_better' | 'lower_better' | 'neutral' }> = {
  crime_count_3yr: { label: 'Major crimes (count)', unit: 'incidents, 3 years', direction: 'neutral' },
  crime_count_year: { label: 'Major crimes (count)', unit: 'incidents, 1 year', direction: 'neutral' },
  ksi_count_5yr: { label: 'Serious collisions (count)', unit: 'people, 5 years', direction: 'neutral' },
  frequent_stops_500m: { label: 'Frequent-service stops within 500 m', unit: 'stops', direction: 'higher_better' },
  health_count_2km: { label: 'Health centres and clinics within 2 km', unit: 'places', direction: 'higher_better' },
  grocery_count_1km: { label: 'Grocery stores within 1 km', unit: 'stores', direction: 'higher_better' },
  community_dist_m: { label: 'Nearest community centre', unit: 'm', direction: 'lower_better' },
  park_500m_share: { label: 'Land within 500 m of a park', unit: '% of area', direction: 'higher_better' },
  childcare_spaces_per_100: { label: 'Licensed child care spaces', unit: 'per 100 children aged 0–4', direction: 'higher_better' },
  major_permits_1km: { label: 'Major building permits within 1 km (10+ new homes)', unit: 'permits, 5 years', direction: 'neutral' },
  dev_apps_1km: { label: 'Active development applications within 1 km', unit: 'applications', direction: 'neutral' },
  nef_share: { label: 'Area inside an airport noise zone (NEF 25+)', unit: '% of area', direction: 'lower_better' },
  highway_dist_m: { label: 'Nearest highway', unit: 'm', direction: 'neutral' },
  rail_dist_m: { label: 'Nearest active rail line', unit: 'm', direction: 'neutral' },
  canopy_pct: { label: 'Tree canopy', unit: '% of area', direction: 'higher_better' },
  internet_50_10_pct: { label: 'Road segments with 50/10 Mbps available', unit: '%', direction: 'neutral' },
  rent_avg: { label: 'Average purpose-built rent (CMHC)', unit: '$ per month', direction: 'neutral' },
  crime_assault_rate: { label: 'Assaults', unit: 'per 1,000 residents a year', direction: 'lower_better' },
  crime_bne_rate: { label: 'Break and enters', unit: 'per 1,000 residents a year', direction: 'lower_better' },
  crime_auto_theft_rate: { label: 'Auto thefts', unit: 'per 1,000 residents a year', direction: 'lower_better' },
  crime_robbery_rate: { label: 'Robberies', unit: 'per 1,000 residents a year', direction: 'lower_better' },
  crime_theft_over_rate: { label: 'Thefts over $5,000', unit: 'per 1,000 residents a year', direction: 'lower_better' },
};

export function metricCatalogue(cfg: PipelineConfig): MetricCatalogue {
  const cat: MetricCatalogue = {};
  for (const [id, m] of Object.entries(cfg.census.metrics)) cat[id] = { label: m.label, unit: m.unit, direction: 'neutral' };
  for (const [id, m] of Object.entries(EXTRA_METRICS)) cat[id] = m;
  for (const l of cfg.layers.layers) cat[l.metric] = { label: l.tooltip_label, unit: l.value_unit, direction: l.direction };
  for (const [id, b] of Object.entries(cfg.census.breakdowns)) cat[`breakdown:${id}`] = { label: b.label, unit: b.unit, direction: 'neutral' };
  return cat;
}

export async function buildMeta(
  db: pg.ClientBase,
  v: string,
  cfg: PipelineConfig,
  scores: ScoreSummary,
  sourceStatus: SourceStatus[],
  builtAt: string,
  districtClasses: Record<string, number[] | null> = {},
): Promise<Record<string, unknown>> {
  const statusOf = new Map(sourceStatus.map((s) => [s.id, s]));
  const stale = (ids: string[]) => ids.some((id) => statusOf.get(id)?.status === 'stale');
  const index = await db.query<{ id: string; unit: string; city: string; name: string; slug: string; district: string | null }>(
    `SELECT id, unit, city, name, slug, district FROM areas WHERE version = $1 AND unit = ANY($2::text[]) ORDER BY city, name`,
    [v, [...MAIN_UNITS]],
  );
  // Cities with main areas in this version, in display order, with their bounding box (for the city picker).
  const ext = await db.query<{ city: string; x1: number; y1: number; x2: number; y2: number }>(
    `SELECT city, ST_XMin(e) AS x1, ST_YMin(e) AS y1, ST_XMax(e) AS x2, ST_YMax(e) AS y2
       FROM (SELECT city, ST_Extent(geom)::geometry AS e FROM areas WHERE version = $1 AND unit = ANY($2::text[]) GROUP BY city) t`,
    [v, [...MAIN_UNITS]],
  );
  const extOf = new Map(ext.rows.map((r) => [r.city, r]));
  const round = (n: number) => Math.round(n * 1000) / 1000;
  const cities = CITIES.filter((c) => extOf.has(c)).map((c) => {
    const e = extOf.get(c)!;
    return { id: c, label: CITY_LABEL[c], bbox: [round(e.x1), round(e.y1), round(e.x2), round(e.y2)] };
  });
  // Availability for the active build (D-173): per layer and city, whether the map can colour it and, if not, why;
  // per overlay, how many features this build holds. The UI explains empty layers and overlays from this.
  const shares = await db.query<{ metric_id: string; city: string; share: number }>(
    `SELECT m.metric_id, a.city, (count(*) FILTER (WHERE m.value IS NOT NULL))::float8 / count(*) AS share
       FROM area_metrics m JOIN areas a ON a.version = m.version AND a.id = m.area_id
      WHERE m.version = $1 AND a.unit = ANY($2::text[]) AND coalesce(a.population, 0) > 0 GROUP BY 1, 2`,
    [v, [...MAIN_UNITS]],
  );
  const shareOf = new Map(shares.rows.map((r) => [`${r.metric_id}|${r.city}`, r.share]));
  const availability = (l: PipelineConfig['layers']['layers'][number], c: City): LayerAvailability => {
    if (l.units[c].length === 0) return 'not_offered';
    const share = shareOf.get(`${l.metric}|${c}`) ?? 0;
    if (share > 0) return share < 0.9 ? 'partial' : 'ok';
    const srcs = cfg.sources.filter((s) => l.sources.includes(s.id));
    return srcs.length > 0 && srcs.every((s) => s.covers?.length && !s.covers.includes(c)) ? 'no_source' : 'not_loaded';
  };
  const overlayRows = new Map<string, number>();
  for (const r of (await db.query<{ type: string; n: number }>(
    `SELECT type, count(*)::int AS n FROM overlays WHERE version = $1 GROUP BY type
     UNION ALL SELECT type, count(*)::int FROM pois WHERE version = $1 GROUP BY type`,
    [v],
  )).rows) overlayRows.set(r.type, (overlayRows.get(r.type) ?? 0) + r.n);
  const layers = cfg.layers.layers
    .filter((l) => l.enabled)
    .map((l) => ({
      id: l.id,
      name: l.name,
      icon: l.icon,
      kind: l.kind,
      metric: l.metric,
      direction: l.direction,
      scale: l.ramp === 'diverging' ? 'diverging' : 'sequential',
      ramp: l.ramp,
      // Configured units that actually have data in this version (e.g. no census tracts until StatCan is loaded).
      units: Object.fromEntries(
        CITIES.map((c) => [c, l.units[c].filter((u) => u === 'hex' || u === 'cmhc_zone' || scores.unitsWithData[l.id]?.[c]?.includes(u))]),
      ),
      legend_label: l.legend_label,
      tooltip_label: l.tooltip_label,
      value_unit: l.value_unit,
      precision: l.precision,
      caveat: l.caveat,
      sources: l.sources,
      phase: 1,
      year: scores.years[l.id] ?? '',
      classes: scores.classes[l.id] ?? {},
      // Zoomed-out district view (D-176): one GTA-wide set of breaks.
      district_classes: districtClasses[l.id] ?? null,
      scored: scores.scored[l.id] ?? Object.fromEntries(CITIES.map((c) => [c, false])),
      stale: stale(l.sources),
      availability: Object.fromEntries(CITIES.map((c) => [c, availability(l, c)])),
    }));
  const sources = cfg.sources
    .filter((s) => s.enabled)
    .map((s) => {
      const st = statusOf.get(s.id);
      return {
        id: s.id,
        name: s.name,
        publisher: s.publisher,
        licence: s.licence,
        url: s.page,
        unit: s.unit ?? s.poi_type ?? s.zone_unit ?? s.role,
        period: s.period ?? (typeof s.years === 'string' ? s.years : ''),
        refresh: s.refresh,
        last_refreshed: st?.last_refreshed ? st.last_refreshed.slice(0, 10) : null,
        status: st?.status ?? 'missing',
        attribution: s.attribution ?? `Contains information from ${s.publisher} (${s.licence}).`,
        limits: cfg.layers.layers.find((l) => l.sources.includes(s.id))?.caveat ?? '',
        rounded: s.rounded ?? false,
      };
    });
  const censusYears = Object.fromEntries(Object.entries(cfg.census.topics).map(([k, t]) => [k, t.year]));
  return {
    version: v,
    built_at: builtAt,
    census_years: censusYears,
    tiles: {
      areas: `/tiles/${v}/areas.pmtiles`,
      points: `/tiles/${v}/points.pmtiles`,
      overlays: `/tiles/${v}/overlays.pmtiles`,
      heat: `/tiles/${v}/heat.pmtiles`,
      table: `/tiles/${v}/table.json`,
    },
    dock_order: cfg.layers.dock_order,
    layers,
    overlays: cfg.layers.overlays.filter((o) => o.enabled).map((o) => ({ ...o, stale: stale(o.sources), rows: o.types.filter((t) => !t.endsWith('_unavailable')).reduce((n, t) => n + (overlayRows.get(t) ?? 0), 0) })),
    chips: cfg.layers.chips,
    sources,
    cities,
    areas_index: index.rows,
    rates: cfg.rates,
    zoom: cfg.layers.zoom,
    scoring: cfg.layers.scoring,
    coverage_box: { min_lat: 43.4, max_lat: 44.5, min_lng: -80.1, max_lng: -78.6 },
    catalogue: metricCatalogue(cfg),
    // French labels for layers, overlays, chips, panel metrics and breakdowns; the web app swaps them in for ?lang=fr.
    i18n: cfg.fr ? { fr: cfg.fr } : {},
  };
}
