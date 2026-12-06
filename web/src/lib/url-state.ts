/**
 * Map state in the URL (FR-19, SPEC.md §15 "URL state"), versioned with v=1. Unknown or invalid params are
 * dropped and reported so the UI can show a toast (E-26). No address ever goes in the URL; L13 never appears.
 */
import { LANG } from '@/lib/i18n';
export interface MapState {
  center: [number, number] | null; // lng, lat
  zoom: number | null;
  layer: string | null; // 'match' or a layer id
  overlays: string[];
  priorities: Record<string, number>; // chip id -> weight 0–3
  area: string | null;
  compare: string[];
  pin: { lat: number; lng: number } | null;
}

export const EMPTY_STATE: MapState = { center: null, zoom: null, layer: null, overlays: [], priorities: {}, area: null, compare: [], pin: null };

const AREA_ID = /^(tor_nbhd_\d{3}|mis_area_[a-z0-9-]{1,60}|ct_area_\d{7}\.\d{2}|ct_\d{7}\.\d{2}|peel_div_\d{2})$/;
const KNOWN = new Set(['v', 'c', 'layer', 'ov', 'p', 'a', 'cmp', 'pin', 'lang']);

export interface Known {
  layers: Set<string>;
  overlays: Set<string>;
  chips: Set<string>;
}

export function parseState(params: URLSearchParams, known: Known): { state: MapState; dropped: string[] } {
  const s: MapState = { ...EMPTY_STATE, overlays: [], priorities: {}, compare: [] };
  const dropped: string[] = [];
  for (const k of params.keys()) if (!KNOWN.has(k)) dropped.push(k);
  const v = params.get('v');
  if (v !== null && v !== '1') dropped.push('v');

  const c = params.get('c');
  if (c) {
    const [lng, lat, z] = c.split(',').map(Number);
    if ([lng, lat, z].every((x) => Number.isFinite(x)) && lat! > 43 && lat! < 44.9 && lng! > -80.5 && lng! < -77.9 && z! >= 7 && z! <= 16) {
      s.center = [lng!, lat!];
      s.zoom = z!;
    } else dropped.push('c');
  }
  const layer = params.get('layer');
  if (layer) {
    if (layer === 'match' || known.layers.has(layer)) s.layer = layer;
    else dropped.push('layer');
  }
  const ov = params.get('ov');
  if (ov)
    for (const o of ov.split(',')) {
      if (known.overlays.has(o)) s.overlays.push(o);
      else dropped.push('ov');
    }
  const p = params.get('p');
  if (p) {
    for (const part of p.split(',')) {
      const [chip, w] = part.split(':');
      const weight = Number(w ?? 1);
      if (chip && known.chips.has(chip) && Number.isInteger(weight) && weight >= 0 && weight <= 3) s.priorities[chip] = weight;
      else dropped.push('p');
    }
  }
  const a = params.get('a');
  if (a) {
    if (AREA_ID.test(a)) s.area = a;
    else dropped.push('a');
  }
  const cmp = params.get('cmp');
  if (cmp)
    for (const id of cmp.split(',').slice(0, 3)) {
      if (AREA_ID.test(id) && !s.compare.includes(id)) s.compare.push(id);
      else dropped.push('cmp');
    }
  const pin = params.get('pin');
  if (pin) {
    const [lat, lng] = pin.split(',').map(Number);
    if (Number.isFinite(lat) && Number.isFinite(lng) && lat! > 43.4 && lat! < 44.5 && lng! > -80.1 && lng! < -78.6) s.pin = { lat: lat!, lng: lng! };
    else dropped.push('pin');
  }
  return { state: s, dropped: [...new Set(dropped)] };
}

export function serializeState(s: MapState): URLSearchParams {
  const p = new URLSearchParams();
  p.set('v', '1');
  if (s.center && s.zoom !== null) p.set('c', `${s.center[0].toFixed(4)},${s.center[1].toFixed(4)},${s.zoom.toFixed(2)}`);
  if (s.layer) p.set('layer', s.layer);
  if (s.overlays.length) p.set('ov', s.overlays.join(','));
  const pr = Object.entries(s.priorities);
  if (pr.length) p.set('p', pr.map(([k, w]) => `${k}:${w}`).join(','));
  if (s.area) p.set('a', s.area);
  if (s.compare.length) p.set('cmp', s.compare.join(','));
  // A pin is a rounded point (≈100 m), never an address.
  if (s.pin) p.set('pin', `${s.pin.lat.toFixed(3)},${s.pin.lng.toFixed(3)}`);
  // Share links keep the language (P2-6).
  if (LANG !== 'en') p.set('lang', LANG);
  return p;
}
