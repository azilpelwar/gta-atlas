import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { parse } from 'yaml';
import { z } from 'zod';

const unitEnum = z.enum(['tor_nbhd', 'mis_area', 'ct', 'peel_div', 'hex', 'cmhc_zone']);
const direction = z.enum(['higher_better', 'lower_better', 'neutral']);

export const layerSchema = z.object({
  id: z.string().regex(/^l\d{2}$/),
  name: z.string(),
  icon: z.string(),
  kind: z.enum(['dock', 'panel']),
  metric: z.string(),
  direction,
  ramp: z.enum(['blue', 'heat']),
  value_unit: z.string(),
  legend_label: z.string(),
  tooltip_label: z.string(),
  precision: z.number().int().min(0).max(3),
  units: z.object({ toronto: z.array(unitEnum), mississauga: z.array(unitEnum) }),
  caveat: z.string(),
  sources: z.array(z.string()),
  enabled: z.boolean().default(true),
});
export type LayerConfig = z.infer<typeof layerSchema>;

const layersFileSchema = z.object({
  zoom: z.object({ ct_from: z.number(), hex_from: z.number(), data_min: z.number() }),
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
    format: z.enum(['geojson', 'csv', 'xlsx_profile', 'census_csv', 'arcgis_census', 'overpass', 'geotiff']),
    role: z.enum(['boundary', 'census', 'incidents', 'pois', 'parks', 'overlays', 'zones', 'grid', 'osm', 'coverage']),
    refresh: z.string(),
    unit: unitEnum.optional(),
    city: z.enum(['toronto', 'mississauga', 'by_location']).optional(),
    zone_unit: z.enum(['peel_div', 'cmhc_zone', 'area']).optional(),
    kind: z.enum(['crime', 'ksi']).optional(),
    poi_type: z.string().optional(),
    overlay_type: z.string().optional(),
    fields: z.record(z.string(), z.string()).default({}),
    filter: z.record(z.string(), z.array(z.string())).optional(),
    // arcgis_census: census key -> column, sum of columns ("A + B") or share ("A / B * 100").
    census_keys: z.record(z.string(), z.string()).optional(),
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
  }),
  limits: z.object({ min_price: z.number(), max_price: z.number() }),
  trreb_link: z.object({ label: z.string(), url: z.string() }),
});
export type RatesConfig = z.infer<typeof ratesSchema>;

export interface PipelineConfig {
  layers: LayersFile;
  sources: SourceConfig[];
  sourceDefaults: { max_change: number; timeout_ms: number };
  census: CensusConfig;
  rates: RatesConfig;
}

async function readYaml(file: string): Promise<unknown> {
  return parse(await readFile(file, 'utf8'));
}

export async function loadPipelineConfig(dir: string): Promise<PipelineConfig> {
  const [layers, sources, census, rates] = await Promise.all([
    readYaml(path.join(dir, 'layers.yaml')).then((v) => layersFileSchema.parse(v)),
    readYaml(path.join(dir, 'sources.yaml')).then((v) => sourcesFileSchema.parse(v)),
    readYaml(path.join(dir, 'census.yaml')).then((v) => censusFileSchema.parse(v)),
    readYaml(path.join(dir, 'rates.yaml')).then((v) => ratesSchema.parse(v)),
  ]);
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
  return { layers, sources: sources.sources, sourceDefaults: sources.defaults, census, rates };
}
