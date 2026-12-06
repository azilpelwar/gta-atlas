/** The version manifest served by GET /meta (docs/API.md) and the metric catalogue used by area records. */
import type pg from 'pg';
import type { PipelineConfig } from './config.js';
import type { ScoreSummary } from './transforms.js';
import type { MetricCatalogue } from '../src/modules/areas/record.js';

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
  major_permits_1km: { label: 'Major building permits within 1 km', unit: 'permits, 5 years', direction: 'neutral' },
  nef_share: { label: 'Area inside an airport noise zone (NEF 25+)', unit: '% of area', direction: 'lower_better' },
  highway_dist_m: { label: 'Nearest highway', unit: 'm', direction: 'neutral' },
  rail_dist_m: { label: 'Nearest active rail line', unit: 'm', direction: 'neutral' },
  canopy_pct: { label: 'Tree canopy', unit: '% of area', direction: 'higher_better' },
  internet_50_10_pct: { label: 'Road segments with 50/10 Mbps available', unit: '%', direction: 'neutral' },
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
): Promise<Record<string, unknown>> {
  const statusOf = new Map(sourceStatus.map((s) => [s.id, s]));
  const stale = (ids: string[]) => ids.some((id) => statusOf.get(id)?.status === 'stale');
  const index = await db.query<{ id: string; unit: string; city: string; name: string; slug: string }>(
    `SELECT id, unit, city, name, slug FROM areas WHERE version = $1 AND unit IN ('tor_nbhd', 'mis_area') ORDER BY city, name`,
    [v],
  );
  const layers = cfg.layers.layers
    .filter((l) => l.enabled)
    .map((l) => ({
      id: l.id,
      name: l.name,
      icon: l.icon,
      kind: l.kind,
      metric: l.metric,
      direction: l.direction,
      scale: l.ramp === 'heat' ? 'diverging' : 'sequential',
      ramp: l.ramp,
      // Configured units that actually have data in this version (e.g. no census tracts until StatCan is loaded).
      units: {
        toronto: l.units.toronto.filter((u) => u === 'hex' || u === 'cmhc_zone' || scores.unitsWithData[l.id]?.toronto?.includes(u)),
        mississauga: l.units.mississauga.filter((u) => u === 'cmhc_zone' || scores.unitsWithData[l.id]?.mississauga?.includes(u)),
      },
      legend_label: l.legend_label,
      tooltip_label: l.tooltip_label,
      value_unit: l.value_unit,
      precision: l.precision,
      caveat: l.caveat,
      sources: l.sources,
      phase: 1,
      year: scores.years[l.id] ?? '',
      classes: scores.classes[l.id] ?? {},
      scored: scores.scored[l.id] ?? { toronto: false, mississauga: false },
      stale: stale(l.sources),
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
    overlays: cfg.layers.overlays.filter((o) => o.enabled).map((o) => ({ ...o, stale: stale(o.sources) })),
    chips: cfg.layers.chips,
    sources,
    areas_index: index.rows,
    rates: cfg.rates,
    zoom: cfg.layers.zoom,
    scoring: cfg.layers.scoring,
    coverage_box: { min_lat: 43.4, max_lat: 44.1, min_lng: -80.1, max_lng: -78.9 },
    catalogue: metricCatalogue(cfg),
  };
}
