/** Names for map points (D-182): the hover/tap tooltip text and the zoomed-in label layer. */
import type { LayerSpecification, StyleSpecification } from 'maplibre-gl';
import type { ThemeName } from '@/design/tokens';
import { t } from '@/lib/i18n';

const POINT_KIND: Record<string, [string, string]> = {
  school: ['Publicly funded school', 'École financée par les fonds publics'],
  private_school: ['Private school', 'École privée'],
  child_care: ['Child care centre', 'Service de garde'],
  hospital: ['Hospital', 'Hôpital'],
  grocery: ['Grocery', 'Épicerie'],
  library: ['Library', 'Bibliothèque'],
  station: ['Station', 'Station'],
  permit: ['Building permit', 'Permis de construire'],
};

/** Tooltip text for a point feature: "Name · Private school". */
export function pointLabel(p: Record<string, unknown>): string | null {
  // A permit's "name" is its permit number: say only what it is.
  const name = p.type === 'permit' ? '' : String(p.name ?? '').trim();
  const kind = POINT_KIND[String(p.type ?? '')];
  if (!name && !kind) return null;
  return [name, kind ? t(kind[0], kind[1]) : null].filter(Boolean).join(' · ');
}

/** Zoom from which point names are drawn on the map. */
export const POINT_LABEL_MINZOOM = 14;

/**
 * A symbol layer that writes each point's name beside it, for the active layer's point types (permits excluded: their
 * "name" is a permit number). Uses the basemap's own font; null when the style has no glyphs (blank basemap).
 */
export function pointLabelLayer(style: StyleSpecification, pointTypes: string[], theme: ThemeName): LayerSpecification | null {
  if (!style.glyphs) return null;
  const types = pointTypes.filter((x) => x !== 'permit');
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
