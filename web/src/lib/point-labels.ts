/** Names for map points (D-182): the hover/tap tooltip text and the zoomed-in label layer. */
import type { LayerSpecification, StyleSpecification } from 'maplibre-gl';
import type { ThemeName } from '@/design/tokens';
import { t } from '@/lib/i18n';

export const POINT_KIND: Record<string, [string, string]> = {
  school: ['Publicly funded school', 'École financée par les fonds publics'],
  private_school: ['Private school', 'École privée'],
  child_care: ['Child care centre', 'Service de garde'],
  hospital: ['Hospital', 'Hôpital'],
  grocery: ['Grocery store', 'Épicerie'],
  library: ['Library', 'Bibliothèque'],
  community_centre: ['Community centre', 'Centre communautaire'],
  station: ['Station', 'Station'],
  permit: ['Building permit', 'Permis de construire'],
  dev_app: ['Development application', "Demande d'aménagement"],
  pharmacy: ['Pharmacy', 'Pharmacie'],
  cafe: ['Café or restaurant', 'Café ou restaurant'],
  clinic: ['Clinic', 'Clinique'],
  health_centre: ['Community health centre', 'Centre de santé communautaire'],
  park: ['Park', 'Parc'],
};
const CAFE: Record<string, [string, string]> = {
  cafe: ['Café', 'Café'],
  restaurant: ['Restaurant', 'Restaurant'],
  fast_food: ['Fast food', 'Restauration rapide'],
};

const MODE: Record<string, [string, string]> = {
  subway: ['Subway station', 'Station de métro'],
  lrt: ['LRT station', 'Station de TLR'],
  go: ['GO station', 'Gare GO'],
  transitway: ['Transitway station', 'Station du Transitway'],
};
const LEVEL: Record<string, [string, string]> = {
  elementary: ['Elementary', 'Élémentaire'],
  secondary: ['Secondary', 'Secondaire'],
  'elementary and secondary': ['Elementary and secondary', 'Élémentaire et secondaire'],
};

/** What a point is, in the page language: "Subway station", "Private school". */
export function pointKind(type: string, sub?: unknown): string | null {
  const mode = typeof sub === 'string' ? MODE[sub] : undefined;
  if (type === 'station' && mode) return t(mode[0], mode[1]);
  const cafe = typeof sub === 'string' ? CAFE[sub] : undefined;
  if (type === 'cafe' && cafe) return t(cafe[0], cafe[1]);
  if (type === 'health_centre' && typeof sub === 'string' && sub.trim()) return sub.trim();
  const k = POINT_KIND[type];
  return k ? t(k[0], k[1]) : null;
}

/** Hover/tap text for a point feature: "Name · Private school · Elementary", "Name · Publicly funded school · EQAO 72%". */
export function pointLabel(p: Record<string, unknown>): string | null {
  const type = String(p.type ?? '');
  // A permit's "name" is its permit number: say only what it is.
  const name = type === 'permit' ? '' : String(p.name ?? '').trim();
  const kind = pointKind(type, p.sub);
  if (!name && !kind) return null;
  const extra: string[] = [];
  const level = typeof p.sub === 'string' ? LEVEL[p.sub] : undefined;
  if ((type === 'school' || type === 'private_school') && level) extra.push(t(level[0], level[1]));
  if (type === 'school' && typeof p.eqao === 'number' && Number.isFinite(p.eqao)) extra.push(`EQAO ${Math.round(p.eqao)}%`);
  if (type === 'park' && typeof p.ha === 'number' && p.ha > 0) extra.push(`${p.ha >= 10 ? Math.round(p.ha) : Math.round(p.ha * 10) / 10} ha`);
  return [name, kind, ...extra].filter(Boolean).join(' · ');
}

/** Zoom from which point names are drawn on the map. */
export const POINT_LABEL_MINZOOM = 14;

/**
 * A symbol layer that writes each point's name beside it, for the active layer's point types (permits excluded: their
 * "name" is a permit number; cafés too: too many to label). Uses the basemap's own font; null when the style has no glyphs (blank basemap).
 */
export function pointLabelLayer(style: StyleSpecification, pointTypes: string[], theme: ThemeName): LayerSpecification | null {
  if (!style.glyphs) return null;
  const types = pointTypes.filter((x) => x !== 'permit' && x !== 'cafe');
  if (!types.length) return null;
  const font = style.layers
    .map((l) => (l.type === 'symbol' ? (l.layout as Record<string, unknown> | undefined)?.['text-font'] : undefined))
    .find((f): f is string[] => Array.isArray(f) && f.every((x) => typeof x === 'string')) ?? ['Noto Sans Regular'];
  return {
    id: 'pts-label', type: 'symbol', source: 'points', 'source-layer': 'points', minzoom: POINT_LABEL_MINZOOM,
    filter: ['in', ['get', 'type'], ['literal', types]],
    layout: {
      'text-field': ['get', 'name'], 'text-font': font, 'text-size': 11, 'text-anchor': 'top', 'text-offset': [0, 0.7],
      'text-max-width': 9, 'text-optional': true, 'symbol-sort-key': ['case', ['==', ['get', 'type'], 'private_school'], 1, 0],
    },
    paint: { 'text-color': theme === 'dark' ? '#e5e7eb' : '#1f2937', 'text-halo-color': theme === 'dark' ? '#0f1115' : '#ffffff', 'text-halo-width': 1.4 },
  } as LayerSpecification;
}
