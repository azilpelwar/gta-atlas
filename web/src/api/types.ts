/** Request and response types, copied from docs/API.md (same field names). */

export type City = 'toronto' | 'mississauga' | 'brampton' | 'durham';
export type Unit = 'tor_nbhd' | 'mis_area' | 'ct_area' | 'ct' | 'peel_div';
export type Direction = 'higher_better' | 'lower_better' | 'neutral';
export type MetricStatus = 'ok' | 'suppressed' | 'low_confidence' | 'not_available' | 'stale';

export interface ApiErrorBody {
  error: { code: string; message: string; details: unknown[] };
}

export interface LayerMeta {
  id: string;
  name: string;
  icon: string;
  kind: 'dock' | 'panel';
  metric: string;
  direction: Direction;
  scale?: string;
  ramp: string;
  units: Record<City, string[]>;
  legend_label: string;
  tooltip_label: string;
  value_unit: string;
  precision: number;
  caveat: string;
  sources: string[];
  phase: number;
  year: string;
  classes: Record<City, Record<string, number[] | null>>;
  /** Zoomed-out district view (D-176): one set of breaks ranked across the GTA. Absent in older versions. */
  district_classes?: number[] | null;
  scored: Record<City, boolean>;
  stale: boolean;
  labels?: string[];
  /** Per city in this build (D-173). Absent in versions built before it. */
  availability?: Partial<Record<City, LayerAvailability>>;
}

export type LayerAvailability = 'ok' | 'partial' | 'no_source' | 'not_loaded' | 'not_offered';

export interface OverlayMeta {
  id: string;
  name: string;
  icon: string;
  types: string[];
  caveat: string;
  sources: string[];
  enabled: boolean;
  stale: boolean;
  /** Features of this overlay in this build (D-173); 0 means the overlay has no data. Absent in older versions. */
  rows?: number;
}

export interface ChipMeta {
  id: string;
  name: string;
  icon: string;
  inputs: { layer: string; weight: number; direction?: Direction }[];
}

export interface SourceMeta {
  id: string;
  name: string;
  publisher: string;
  licence: string;
  url: string;
  unit: string;
  period: string;
  refresh?: string;
  last_refreshed: string | null;
  limits: string;
  status: string;
  attribution: string;
  /** The publisher rounds its figures, so a 0 may be a small number (E-08). */
  rounded: boolean;
}

export interface AreaIndexEntry {
  id: string;
  unit: Unit;
  city: City;
  name: string;
  slug: string;
  /** Toronto former municipality (Etobicoke, ...), Durham municipality or Brampton secondary plan (D-158). */
  district?: string | null;
}

export interface Rates {
  as_of: string;
  ontario_ltt: { label: string; source: string; brackets: [number | null, number][]; first_time_buyer_rebate_max: number; first_time_buyer_source: string };
  toronto_mltt: { label: string; effective: string; source: string; brackets: [number | null, number][]; first_time_buyer_rebate_max: number; first_time_buyer_source: string };
  property_tax: Partial<Record<City, { year: number; residential_rate: number; source: string }>>;
  limits: { min_price: number; max_price: number };
  trreb_link?: { label: string; url: string };
  [k: string]: unknown;
}

export interface Meta {
  version: string;
  built_at: string;
  census_years: Record<string, number>;
  tiles: { areas: string; points: string; overlays: string; heat: string; table: string };
  dock_order: string[];
  layers: LayerMeta[];
  overlays: OverlayMeta[];
  chips: ChipMeta[];
  sources: SourceMeta[];
  areas_index: AreaIndexEntry[];
  rates: Rates;
  zoom: { ct_from: number; hex_from: number; data_min?: number; district_until?: number };
  scoring: { min_units_per_city: number; low_conf_population: number; low_conf_events: number };
  coverage_box: { min_lat: number; max_lat: number; min_lng: number; max_lng: number };
  /** Cities with areas in this version, in display order (Phase 2). */
  cities?: { id: City; label: string; bbox: [number, number, number, number] }[];
  i18n?: { fr?: unknown };
}

export interface Metric {
  label: string;
  value: number | null;
  unit: string;
  pct_city: number | null;
  city_median: number | null;
  class: number | null;
  year: string;
  source: string;
  status: MetricStatus;
}

export interface Breakdown {
  label: string;
  unit: string;
  year: string;
  source: string;
  status: string;
  items: { label: string; value: number | null; count: number | null }[];
}

export interface AreaRecord {
  id: string;
  unit: Unit;
  name: string;
  slug: string;
  city: City;
  district: string | null;
  tract: string | null;
  parent: string | null;
  children: string[];
  population: number | null;
  centroid: { lat: number; lng: number };
  bbox: [number, number, number, number];
  low_confidence_reason: string | null;
  metrics: Record<string, Metric>;
  breakdowns: Record<string, Breakdown>;
  nearby_permits: { address: string; units: number | null; year: number | null; distance_m: number }[];
  nearby_child_care: { name: string; address: string | null; spaces: number | null; distance_m: number }[];
  nearby_schools: {
    name: string;
    kind: 'public' | 'private';
    level: string;
    board: string | null;
    eqao: number | null;
    website: string | null;
    distance_m: number;
  }[];
  updated: string;
  version: string;
}

export interface CompareResponse {
  areas: AreaRecord[];
  mixed_cities: boolean;
}

export interface SearchResult {
  type: 'area' | 'address' | 'postal_code';
  label: string;
  sublabel: string;
  area_id: string | null;
  city: City;
  lat: number;
  lng: number;
  approximate: boolean;
}

export interface SearchResponse {
  results: SearchResult[];
  geocoder: 'ok' | 'unavailable' | 'skipped';
  notice?: string;
}

export interface Place {
  id: string;
  name: string;
  distance_m: number;
  lat: number;
  lng: number;
}

export interface School extends Place {
  board: string;
  board_type: string;
  eqao: { value: number | null; year: string; status: string };
  board_lookup_url: string | null;
}

/** A private school near the point (D-180): no EQAO results, and Ontario publishes no fees. */
export interface PrivateSchool extends Place {
  level: string;
  program: string;
  offers_ossd: boolean | null;
  /** The school's own website (https), where fees are posted; null when Ontario's list has none. */
  website: string | null;
}

export interface NearbyResponse {
  point: { lat: number; lng: number };
  covered: boolean;
  city: City | null;
  area: { id: string; name: string; unit: Unit; city: City } | null;
  ct: { id: string; name: string } | null;
  near_border: { id: string; name: string; distance_m: number } | null;
  schools: { elementary: School[]; secondary: School[] };
  /** Up to 3 private schools within 3 km, closest first. */
  private_schools: PrivateSchool[];
  hospital: Place | null;
  grocery: Place | null;
  park: Place | null;
  library: Place | null;
  community_centre: Place | null;
  child_care: Place | null;
  rapid_transit: Place | null;
  highway_onramp: Place | null;
  flood: { status: 'inside' | 'near_edge' | 'outside' | 'not_available'; label: string };
  noise: { airport_zone: string | null; highway_m: number | null; rail_m: number | null; label: string | null };
  internet: { technology: string; max_down_mbps: number | null; meets_50_10: boolean; year: string | null } | null;
  /** Active Toronto development applications within 1 km; null outside Toronto (Phase 2). */
  dev_apps_1km?: number | null;
  board_lookup_note: string;
}

export interface ReportRequest {
  area_id: string;
  metric?: string;
  comment: string;
  email?: string;
  website?: string;
}

export interface ReportResponse {
  id: string;
  status: 'received';
  created_at: string;
}

/** One row of /tiles/<version>/table.json ("View as table", D-122). */
export interface TableRow {
  id: string;
  name: string;
  city: City;
  unit: Unit;
  slug: string;
  population: number | null;
  v: Record<string, number | null>;
  p: Record<string, number>;
  s: Record<string, MetricStatus>;
}

/** GET /places/:id: one map point's details for the place card (D-183). */
export type PlaceType = 'school' | 'private_school' | 'child_care' | 'hospital' | 'library' | 'community_centre' | 'grocery' | 'station' | 'permit' | 'dev_app';
export interface PlaceDetail {
  id: string;
  type: PlaceType;
  name: string;
  lat: number;
  lng: number;
  source: string;
  address: string | null;
  website: string | null;
  opening_hours: string | null;
  facts: Record<string, string | number | boolean | null>;
}

