/**
 * Data-driven MapLibre layers (SPEC.md §15 "Map styling is data-driven"): switching layers or weights only changes
 * filters and paint expressions; geometry is never downloaded again. Colours come from the precomputed class index
 * in the tiles (c_lXX: 0–4 classes, 5 low confidence, 6 no data); My match is a style expression over the tile
 * percentiles (p_lXX, ascending), oriented per chip input.
 */
import type { ExpressionSpecification, FilterSpecification, LayerSpecification } from 'maplibre-gl';
import type { ChipMeta, City, LayerMeta, Meta } from '@/api/types';
import { MAP_NEUTRAL, rampFor, type ThemeName } from '@/design/tokens';
import { CITIES, MAIN_UNIT } from '@/lib/format';

export const CLASS_LOW = 5;
export const CLASS_NA = 6;
export const AREA_UNITS = ['district', 'tor_nbhd', 'mis_area', 'ct_area', 'peel_div', 'ct', 'hex', 'cmhc_zone'] as const;
export type TileUnit = (typeof AREA_UNITS)[number];
export const CLICKABLE: TileUnit[] = ['district', 'tor_nbhd', 'mis_area', 'ct_area', 'ct'];
const MAIN: readonly string[] = ['tor_nbhd', 'mis_area', 'ct_area'];

/**
 * Zoom below which cities show as ~16 districts ranked across the GTA (D-176), or null when this layer has no
 * district view (older data, or a layer with no district values such as rents by CMHC zone).
 */
export function districtUntil(meta: Meta, layer: LayerMeta | 'match'): number | null {
  const z = meta.zoom.district_until;
  if (z === undefined || z === null) return null;
  if (layer === 'match') return z;
  return layer.district_classes ? z : null;
}

export type ZoomLevel = 'district' | 'area' | 'tract';

/** What the map shows at this zoom for the main areas (for the "Showing ..." chip and the legend). */
export function levelAtZoom(meta: Meta, layer: LayerMeta | 'match', zoom: number): ZoomLevel {
  const d = districtUntil(meta, layer);
  if (d !== null && zoom < d) return 'district';
  return zoom >= meta.zoom.ct_from ? 'tract' : 'area';
}

export interface UnitView {
  unit: TileUnit;
  minzoom: number;
  maxzoom: number;
  cities: City[];
}

/** Which tile units draw the active layer, and at which zooms (SPEC.md §4 Zoom rules). */
export function unitViews(meta: Meta, layer: LayerMeta | 'match'): UnitView[] {
  const { ct_from, hex_from } = meta.zoom;
  const dz = districtUntil(meta, layer);
  const views: UnitView[] = [];
  const cities: City[] = [...CITIES];
  // My match draws each city's main areas, then tracts at street zoom where the city has both.
  const unitsFor = (city: City): string[] =>
    layer === 'match' ? (MAIN_UNIT[city] === 'ct_area' ? ['ct_area'] : [MAIN_UNIT[city], 'ct']) : layer.units[city] ?? [];
  for (const city of cities) {
    const units = unitsFor(city);
    const coarse = units.find((u) => u !== 'ct' && u !== 'hex');
    if (coarse) {
      const max = units.includes('ct') ? ct_from : units.includes('hex') ? hex_from : 24;
      // Main areas give way to districts when zoomed out (D-176); police divisions and CMHC zones never do.
      const min = dz !== null && MAIN.includes(coarse) ? dz : 7;
      if (min === dz) {
        const d = views.find((v) => v.unit === 'district');
        if (d) d.cities.push(city);
        else views.push({ unit: 'district', minzoom: 7, maxzoom: dz, cities: [city] });
      }
      const existing = views.find((v) => v.unit === coarse && v.maxzoom === max && v.minzoom === min);
      if (existing) existing.cities.push(city);
      else views.push({ unit: coarse as TileUnit, minzoom: min, maxzoom: max, cities: [city] });
    }
    if (units.includes('hex')) {
      const v = views.find((x) => x.unit === 'hex');
      if (v) v.cities.push(city);
      else views.push({ unit: 'hex', minzoom: hex_from, maxzoom: 24, cities: [city] });
    }
    if (units.includes('ct')) {
      const v = views.find((x) => x.unit === 'ct');
      if (v) v.cities.push(city);
      else views.push({ unit: 'ct', minzoom: ct_from, maxzoom: 24, cities: [city] });
    }
  }
  return views;
}

function rampMatch(prop: ExpressionSpecification, ramp: readonly string[], theme: ThemeName): ExpressionSpecification {
  const n = MAP_NEUTRAL[theme];
  return ['match', prop, 0, ramp[0]!, 1, ramp[1]!, 2, ramp[2]!, 3, ramp[3]!, 4, ramp[4]!, CLASS_LOW, n.lowConf, n.noData] as ExpressionSpecification;
}

/** Class index (0–4, 5 low confidence, 6 no data) for a normal layer. */
export function classExpr(layerId: string): ExpressionSpecification {
  return ['to-number', ['coalesce', ['get', `c_${layerId}`], CLASS_NA]];
}

/**
 * My match score 0–100, or -1 for "not enough data" (fewer than half the chosen priorities have data).
 * score = Σ w_chip · chip(a) / Σ w_chip over chips with data; chip(a) = weighted mean of its oriented percentiles.
 */
export function matchExpr(meta: Meta, priorities: Record<string, number>): ExpressionSpecification {
  const layers = new Map(meta.layers.map((l) => [l.id, l]));
  const chosen = meta.chips.filter((c) => (priorities[c.id] ?? 0) > 0);
  if (chosen.length === 0) return ['literal', -1];
  const chipParts = chosen.map((chip: ChipMeta) => {
    const terms = chip.inputs.flatMap((inp) => {
      const l = layers.get(inp.layer);
      if (!l) return [];
      const dir = inp.direction ?? l.direction;
      const p: ExpressionSpecification = ['to-number', ['get', `p_${l.id}`]];
      const oriented: ExpressionSpecification = dir === 'lower_better' ? ['-', 100, p] : p;
      const has: ExpressionSpecification = ['has', `p_${l.id}`];
      return [{ num: ['case', has, ['*', inp.weight, oriented], 0] as ExpressionSpecification, den: ['case', has, inp.weight, 0] as ExpressionSpecification }];
    });
    const num: ExpressionSpecification = terms.length ? ['+', 0, ...terms.map((t) => t.num)] as ExpressionSpecification : ['literal', 0];
    const den: ExpressionSpecification = terms.length ? ['+', 0, ...terms.map((t) => t.den)] as ExpressionSpecification : ['literal', 0];
    const score: ExpressionSpecification = ['case', ['>', den, 0], ['/', num, den], -1];
    return { w: priorities[chip.id] ?? 1, score };
  });
  const withData = (s: ExpressionSpecification): ExpressionSpecification => ['>=', s, 0];
  const num: ExpressionSpecification = ['+', 0, ...chipParts.map((c) => ['case', withData(c.score), ['*', c.w, c.score], 0])] as unknown as ExpressionSpecification;
  const den: ExpressionSpecification = ['+', 0, ...chipParts.map((c) => ['case', withData(c.score), c.w, 0])] as unknown as ExpressionSpecification;
  const count: ExpressionSpecification = ['+', 0, ...chipParts.map((c) => ['case', withData(c.score), 1, 0])] as unknown as ExpressionSpecification;
  return ['let', 'num', num, 'den', den, 'count', count,
    ['case', ['all', ['>', ['var', 'den'], 0], ['>=', ['var', 'count'], chosen.length / 2]], ['round', ['/', ['var', 'num'], ['var', 'den']]], -1]] as ExpressionSpecification;
}

export function fillColor(meta: Meta, active: LayerMeta | 'match', priorities: Record<string, number>, theme: ThemeName, unit: TileUnit): ExpressionSpecification {
  const n = MAP_NEUTRAL[theme];
  if (active === 'match') {
    const ramp = rampFor('match', theme);
    if (unit === 'hex' || unit === 'peel_div' || unit === 'cmhc_zone') return ['literal', n.noData] as unknown as ExpressionSpecification;
    return ['case', ['==', ['get', 'lc'], 1], n.lowConf,
      ['let', 's', matchExpr(meta, priorities), ['case', ['<', ['var', 's'], 0], n.noData, ['step', ['var', 's'], ramp[0]!, 20, ramp[1]!, 40, ramp[2]!, 60, ramp[3]!, 80, ramp[4]!]]]] as ExpressionSpecification;
  }
  return rampMatch(classExpr(active.id), rampFor(active.ramp, theme), theme);
}

export function lowConfFilter(active: LayerMeta | 'match'): FilterSpecification {
  if (active === 'match') return ['==', ['get', 'lc'], 1] as FilterSpecification;
  return ['==', classExpr(active.id), CLASS_LOW] as FilterSpecification;
}

export function cityFilter(cities: City[]): FilterSpecification {
  return ['in', ['get', 'city'], ['literal', cities]] as FilterSpecification;
}

/** Fill + hatch + outline layers for the active layer, inserted below the basemap labels. */
export function dataLayers(meta: Meta, active: LayerMeta | 'match', priorities: Record<string, number>, theme: ThemeName): LayerSpecification[] {
  const n = MAP_NEUTRAL[theme];
  const out: LayerSpecification[] = [];
  for (const v of unitViews(meta, active)) {
    const filter = v.unit === 'hex' || v.unit === 'cmhc_zone' ? undefined : cityFilter(v.cities);
    const common = { source: 'areas', 'source-layer': v.unit, minzoom: v.minzoom, maxzoom: v.maxzoom, ...(filter ? { filter } : {}) };
    out.push({ id: `data-fill-${v.unit}`, type: 'fill', ...common, paint: { 'fill-color': fillColor(meta, active, priorities, theme, v.unit), 'fill-opacity': ['interpolate', ['linear'], ['zoom'], 11, theme === 'dark' ? 0.84 : 0.72, 13, theme === 'dark' ? 0.6 : 0.5, 15, theme === 'dark' ? 0.42 : 0.34], 'fill-color-transition': { duration: 150 } } } as LayerSpecification);
    out.push({ id: `data-hatch-${v.unit}`, type: 'fill', ...common, filter: filter ? ['all', filter, lowConfFilter(active)] : lowConfFilter(active), paint: { 'fill-pattern': 'atlas-hatch', 'fill-opacity': 0.9 } } as LayerSpecification);
    out.push({
      id: `data-line-${v.unit}`, type: 'line', ...common,
      paint: { 'line-color': n.outline, 'line-width': ['interpolate', ['linear'], ['zoom'], 8, 0.4, 13, 1], 'line-opacity': 0.85 },
    } as LayerSpecification);
  }
  return out;
}

/** Hover and selection outlines (feature-state), and invisible hit layers so areas stay clickable on any layer. */
export function interactionLayers(meta: Meta, theme: ThemeName, active: LayerMeta | 'match' = 'match'): LayerSpecification[] {
  const n = MAP_NEUTRAL[theme];
  const { ct_from } = meta.zoom;
  const dz = districtUntil(meta, active);
  const from = dz ?? 7;
  const zooms: Record<string, [number, number]> = { tor_nbhd: [from, ct_from], mis_area: [from, ct_from], ct_area: [from, 24], ct: [ct_from, 24] };
  if (dz !== null) zooms.district = [7, dz];
  return CLICKABLE.filter((u) => zooms[u]).flatMap((u) => [
    { id: `hit-${u}`, type: 'fill', source: 'areas', 'source-layer': u, minzoom: zooms[u]![0], maxzoom: zooms[u]![1], paint: { 'fill-color': '#000', 'fill-opacity': 0 } },
    {
      id: `state-${u}`, type: 'line', source: 'areas', 'source-layer': u, minzoom: zooms[u]![0], maxzoom: zooms[u]![1],
      paint: {
        'line-color': ['case', ['boolean', ['feature-state', 'selected'], false], n.selected, ['boolean', ['feature-state', 'compare'], false], n.selected, n.hatch],
        'line-width': ['case', ['boolean', ['feature-state', 'selected'], false], 3, ['boolean', ['feature-state', 'hover'], false], 2, ['boolean', ['feature-state', 'compare'], false], 2, 0],
        'line-dasharray': ['case', ['boolean', ['feature-state', 'compare'], false], ['literal', [2, 1]], ['literal', [1, 0]]],
      },
    } as LayerSpecification,
  ] as LayerSpecification[]);
}

export function overlayLayers(meta: Meta, on: string[], theme: ThemeName): LayerSpecification[] {
  const accent = MAP_NEUTRAL[theme].selected;
  const types = new Set(meta.overlays.filter((o) => on.includes(o.id)).flatMap((o) => o.types));
  const out: LayerSpecification[] = [];
  const t = (list: string[]): FilterSpecification => ['in', ['get', 'type'], ['literal', list]] as FilterSpecification;
  if (types.has('flood')) out.push({ id: 'ov-flood', type: 'fill', source: 'overlays', 'source-layer': 'overlays', filter: t(['flood']), paint: { 'fill-color': theme === 'dark' ? '#3b82f6' : '#1d4ed8', 'fill-opacity': 0.35 } });
  if (types.has('flood_unavailable')) out.push({ id: 'ov-flood-na', type: 'fill', source: 'overlays', 'source-layer': 'overlays', filter: t(['flood_unavailable']), paint: { 'fill-pattern': 'atlas-hatch', 'fill-opacity': 0.6 } });
  if (types.has('airport_noise')) out.push({ id: 'ov-noise', type: 'fill', source: 'overlays', 'source-layer': 'overlays', filter: t(['airport_noise']), paint: { 'fill-color': theme === 'dark' ? '#94a3b8' : '#475569', 'fill-opacity': 0.28 } });
  if (types.has('highway') || types.has('rail')) {
    out.push({ id: 'ov-band300', type: 'fill', source: 'overlays', 'source-layer': 'overlays', filter: t(['highway_band_300', 'rail_band_300']), paint: { 'fill-color': theme === 'dark' ? '#94a3b8' : '#64748b', 'fill-opacity': 0.14 } });
    out.push({ id: 'ov-band150', type: 'fill', source: 'overlays', 'source-layer': 'overlays', filter: t(['highway_band_150', 'rail_band_150']), paint: { 'fill-color': theme === 'dark' ? '#94a3b8' : '#64748b', 'fill-opacity': 0.22 } });
  }
  if (types.has('future_transit')) {
    out.push({ id: 'ov-transit-casing', type: 'line', source: 'overlays', 'source-layer': 'overlays', filter: t(['future_transit']), paint: { 'line-color': theme === 'dark' ? '#0f1115' : '#ffffff', 'line-width': 6 } });
    out.push({ id: 'ov-transit', type: 'line', source: 'overlays', 'source-layer': 'overlays', filter: t(['future_transit']), paint: { 'line-color': accent, 'line-width': 3, 'line-dasharray': [2, 1.2] } });
  }
  if (types.has('dev_app')) out.push({ id: 'ov-devapps', type: 'circle', source: 'overlays', 'source-layer': 'overlays', filter: t(['dev_app']), paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 9, 2.5, 14, 5.5], 'circle-color': accent, 'circle-opacity': 0.85, 'circle-stroke-color': theme === 'dark' ? '#0f1115' : '#ffffff', 'circle-stroke-width': 1 } });
  if (types.has('future_station')) out.push({ id: 'ov-station', type: 'circle', source: 'overlays', 'source-layer': 'overlays', filter: t(['future_station']), paint: { 'circle-radius': 5, 'circle-color': theme === 'dark' ? '#0f1115' : '#ffffff', 'circle-stroke-color': accent, 'circle-stroke-width': 2.5 } });
  return out;
}

/** 8×8 diagonal hatch (low confidence, flood map not available). */
export function hatchImage(theme: ThemeName): { width: number; height: number; data: Uint8Array } {
  const size = 8;
  const data = new Uint8Array(size * size * 4);
  const hex = MAP_NEUTRAL[theme].hatch.replace('#', '');
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16));
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const on = (x + y) % size === 0 || (x + y) % size === 1;
      const i = (y * size + x) * 4;
      data[i] = r!;
      data[i + 1] = g!;
      data[i + 2] = b!;
      data[i + 3] = on ? 200 : 0;
    }
  return { width: size, height: size, data };
}
