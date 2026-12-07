import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { parse } from 'yaml';
import { z } from 'zod';

const unitEnum = z.enum(['tor_nbhd', 'mis_area', 'ct_area', 'ct', 'peel_div', 'hex', 'cmhc_zone', 'label_area', 'muni', 'district']);
const direction = z.enum(['higher_better', 'lower_better', 'neutral']);

export const layerSchema = z.object({
  id: z.string().regex(/^l\d{2}$/),
  name: z.string(),
  icon: z.string(),
  kind: z.enum(['dock', 'panel']),
  metric: z.string(),
  direction,
  ramp: z.enum(['safety', 'schools', 'transit', 'people', 'housing', 'amenities', 'environment', 'diverging']),
  value_unit: z.string(),
  legend_label: z.string(),
  tooltip_label: z.string(),
  precision: z.number().int().min(0).max(3),
  units: z.object({ toronto: z.array(unitEnum), mississauga: z.array(unitEnum), brampton: z.array(unitEnum).default([]), durham: z.array(unitEnum).default([]) }),
  caveat: z.string(),
  sources: z.array(z.string()),
  enabled: z.boolean().default(true),
});
export type LayerConfig = z.infer<typeof layerSchema>;

const layersFileSchema = z.object({
  zoom: z.object({ ct_from: z.number(), hex_from: z.number(), data_min: z.number(), district_until: z.number().default(10) }),
  dock_order: z.array(z.string()),
  layers: z.array(layerSchema),
  overlays: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      icon: z.string(),
      types: z.array(z.string()),
      caveat: z.string(),
      sources: z.array(z.string()),
      enabled: z.boolean().default(true),
    }),
  ),
  chips: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      icon: z.string(),
      inputs: z.array(z.object({ layer: z.string(), weight: z.number().positive(), direction: direction.optional() })),
    }),
  ),
  scoring: z.object({
    min_units_per_city: z.number().int().min(1),
    low_conf_population: z.number().int().min(0),
    low_conf_events: z.number().int().min(0),
    winsor_low: z.number().min(0).max(0.5),
    winsor_high: z.number().min(0.5).max(1),
  }),
});
export type LayersFile = z.infer<typeof layersFileSchema>;

export const sourceSchema = z
  .object({
    id: z.string().regex(/^[a-z0-9_]+$/),
    name: z.string(),
    publisher: z.string(),
    licence: z.string(),
    page: z.string(),
    attribution: z.string().optional(),
    format: z.enum(['geojson', 'csv', 'xlsx_profile', 'census_csv', 'arcgis_census', 'statcan_sdmx', 'overpass', 'geotiff']),
    role: z.enum(['boundary', 'census', 'incidents', 'pois', 'parks', 'overlays', 'zones', 'grid', 'osm', 'coverage']),
    refresh: z.string(),
    unit: unitEnum.optional(),
    city: z.enum(['toronto', 'mississauga', 'brampton', 'durham', 'by_location']).optional(),
    zone_unit: z.enum(['peel_div', 'cmhc_zone', 'area', 'ct_rate']).optional(),
    kind: z.enum(['crime', 'ksi']).optional(),
    poi_type: z.string().optional(),
    overlay_type: z.string().optional(),
    fields: z.record(z.string(), z.string()).default({}),
    filter: z.record(z.string(), z.array(z.string())).optional(),
    exclude: z.record(z.string(), z.array(z.string())).optional(),
    recent: z.object({ field: z.string(), years: z.number().int().min(1).max(50) }).optional(),
    // Point coordinates are projected in this SRID (e.g. 2019 = NAD27 / MTM zone 10, used by City of Toronto).
    xy_srid: z.number().int().optional(),
    // arcgis_census: census key -> column, sum of columns ("A + B") or share ("A / B * 100").
    census_keys: z.record(z.string(), z.string()).optional(),
    // Cities the source covers; its metrics are "not available" elsewhere (blankOutsideSourceCities).
    // coverage role: authority names whose flood maps are loaded (available); all others show as unavailable.
    available_values: z.array(z.string()).optional(),
    // live is an ArcGIS FeatureServer query (f=geojson) with more rows than one page: fetch it page by page.
    arcgis_paged: z.boolean().optional(),
    // CSV without coordinates: add lat/lng by joining `key` to `ref_key` in a CSV of points (GeoJSON `geometry` column).
    join_points: z.object({ url: z.string().url(), key: z.string(), ref_key: z.string() }).optional(),
    // live is an XLSX of addresses (Ontario licensed child care): keep active sites in these municipalities and
    // geocode them (pipeline/sources/geocoded.ts, D-159). ckan_match picks the monthly table by resource name.
    geocode_xlsx: z.object({ municipalities: z.array(z.string()).min(1), ckan_match: z.string().optional() }).optional(),
    // live is Ontario's private school site list (XLSX): join the contact list (`contacts`, CSV or XLSX) by School
    // Number for each school's website (pipeline/sources/private-schools.ts, D-180). *_match pick resources by name.
    private_schools: z.object({ contacts: z.string(), contacts_match: z.string().optional(), ckan_match: z.string().optional() }).optional(),
    // keep only rows whose listed columns hold a number above 0 (e.g. permits that create homes).
    positive: z.array(z.string()).optional(),
    // live: gtfs — the GTFS feeds turned into rapid stations and frequent stops (pipeline/sources/gtfs.ts).
    gtfs_feeds: z.array(z.object({ id: z.string().regex(/^[a-z0-9_]+$/), url: z.string().url(), rapid_name_pattern: z.string().optional(), rapid_mode: z.string().optional() })).optional(),
    // live: ised_nbd — ISED pseudo-household points + speeds, summed per dissemination block (pipeline/sources/broadband.ts).
    ised_nbd: z.object({ phh_url: z.string().url(), speeds_url: z.string().url() }).optional(),
    // the publisher rounds its figures (StatCan random rounding to 5): a 0 is shown as "0 or near 0" (E-08).
    rounded: z.boolean().optional(),
    covers: z.array(z.enum(['toronto', 'mississauga', 'brampton', 'durham'])).optional(),
    // statcan_sdmx: keep tracts whose CTUID starts with one of these CMA codes, and emit rows for these units.
    ct_prefixes: z.array(z.string().regex(/^\d{3}$/)).optional(),
    census_units: z.array(z.enum(['ct', 'ct_area'])).optional(),
    group_by_name: z.boolean().optional(),
    boundary_version: z.string().optional(),
    years: z.union([z.number(), z.string()]).optional(),
    period: z.string().optional(),
    min_rows: z.number().int().min(0).default(1),
    max_change: z.number().optional(),
    fixture: z.string().nullable(),
    live: z.string().nullable(),
    enabled: z.boolean().default(true),
  })
  .passthrough();
export type SourceConfig = z.infer<typeof sourceSchema>;

const sourcesFileSchema = z.object({
  defaults: z.object({ max_change: z.number(), timeout_ms: z.number() }),
  sources: z.array(sourceSchema),
});

const censusFileSchema = z.object({
  topics: z.record(z.string(), z.object({ year: z.number().int(), release_2026: z.string().nullable() })),
  metrics: z.record(
    z.string(),
    z.object({
      topic: z.string(),
      formula: z.enum(['value', 'ratio', 'density', 'change']),
      key: z.string().optional(),
      num: z.string().optional(),
      den: z.string().optional(),
      label: z.string(),
      unit: z.string(),
      precision: z.number().int(),
    }),
  ),
  breakdowns: z.record(
    z.string(),
    z.object({
      topic: z.string(),
      label: z.string(),
      unit: z.string(),
      l13: z.boolean(),
      top: z.number().int().optional(),
      // Census key holding the whole population the shares are of. Without it, shares are of the listed items.
      total: z.string().optional(),
      items: z.union([z.array(z.string()), z.literal('dynamic')]),
    }),
  ),
  labels: z.record(z.string(), z.string()),
});
export type CensusConfig = z.infer<typeof censusFileSchema>;

const bracket = z.tuple([z.number().nullable(), z.number().min(0).max(1)]);
const ratesSchema = z.object({
  as_of: z.string(),
  ontario_ltt: z.object({
    label: z.string(),
    source: z.string(),
    brackets: z.array(bracket),
    first_time_buyer_rebate_max: z.number(),
    first_time_buyer_source: z.string(),
  }),
  toronto_mltt: z.object({
    label: z.string(),
    effective: z.string(),
    source: z.string(),
    brackets: z.array(bracket),
    first_time_buyer_rebate_max: z.number(),
    first_time_buyer_source: z.string(),
  }),
  property_tax: z.object({
    toronto: z.object({ year: z.number(), residential_rate: z.number(), source: z.string() }),
    mississauga: z.object({ year: z.number(), residential_rate: z.number(), source: z.string() }),
    brampton: z.object({ year: z.number(), residential_rate: z.number(), source: z.string() }).optional(),
    durham: z.object({ year: z.number(), residential_rate: z.number(), source: z.string() }).optional(),
  }),
  limits: z.object({ min_price: z.number(), max_price: z.number() }),
  trreb_link: z.object({ label: z.string(), url: z.string() }),
});
export type RatesConfig = z.infer<typeof ratesSchema>;

const label = z.object({ label: z.string().min(1).max(200), unit: z.string().max(120) });
const frenchSchema = z.object({
  layers: z.record(z.string(), z.object({ name: z.string().min(1), legend_label: z.string(), tooltip_label: z.string(), value_unit: z.string(), caveat: z.string() })),
  overlays: z.record(z.string(), z.object({ name: z.string().min(1), caveat: z.string() })),
  chips: z.record(z.string(), z.string().min(1)),
  metrics: z.record(z.string(), label),
  breakdowns: z.record(z.string(), label),
});
export type FrenchLabels = z.infer<typeof frenchSchema>;

export interface PipelineConfig {
  layers: LayersFile;
  /** French labels (config/layers.fr.yaml, Phase 2 P2-6); null when the file is absent. */
  fr: FrenchLabels | null;
  sources: SourceConfig[];
  sourceDefaults: { max_change: number; timeout_ms: number };
  census: CensusConfig;
  rates: RatesConfig;
}

async function readYaml(file: string): Promise<unknown> {
  return parse(await readFile(file, 'utf8'));
}

export async function loadPipelineConfig(dir: string): Promise<PipelineConfig> {
  const [layers, sources, census, rates, fr] = await Promise.all([
    readYaml(path.join(dir, 'layers.yaml')).then((v) => layersFileSchema.parse(v)),
    readYaml(path.join(dir, 'sources.yaml')).then((v) => sourcesFileSchema.parse(v)),
    readYaml(path.join(dir, 'census.yaml')).then((v) => censusFileSchema.parse(v)),
    readYaml(path.join(dir, 'rates.yaml')).then((v) => ratesSchema.parse(v)),
    readYaml(path.join(dir, 'layers.fr.yaml')).then((v) => frenchSchema.parse(v), (err: NodeJS.ErrnoException) => {
      if (err.code === 'ENOENT') return null;
      throw err;
    }),
  ]);
  // Every layer, overlay and chip needs a French label once the French file exists (no half-translated UI).
  if (fr) {
    const missing = [
      ...layers.layers.filter((l) => !fr.layers[l.id]).map((l) => `layer ${l.id}`),
      ...layers.overlays.filter((o) => !fr.overlays[o.id]).map((o) => `overlay ${o.id}`),
      ...layers.chips.filter((c) => !fr.chips[c.id]).map((c) => `chip ${c.id}`),
    ];
    if (missing.length) throw new Error(`config/layers.fr.yaml is missing ${missing.join(', ')}`);
  }
  // Rule (SPEC.md §5, AC-14): no Languages-and-origins item may be configured as a map layer.
  for (const l of layers.layers) {
    if (/lang|origin|vismin|minority|ethnic|religion|immigra/i.test(l.metric)) {
      throw new Error(`layer ${l.id} uses a population-group metric (${l.metric}); not allowed`);
    }
  }
  const ids = new Set<string>();
  for (const s of sources.sources) {
    if (ids.has(s.id)) throw new Error(`duplicate source id ${s.id}`);
    ids.add(s.id);
  }
  return { layers, fr, sources: sources.sources, sourceDefaults: sources.defaults, census, rates };
}
