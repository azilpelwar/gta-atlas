import { useEffect, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import type { LayerSpecification, MapGeoJSONFeature, StyleSpecification } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
// maplibre-gl 6 is ESM only: bundlers must point it at its worker module (v5-to-v6 migration guide).
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import { Protocol } from 'pmtiles';
import type { LayerMeta, Meta } from '@/api/types';
import type { ThemeName } from '@/design/tokens';
import { MAP_NEUTRAL } from '@/design/tokens';
import { CLICKABLE, dataLayers, districtUntil, hatchImage, interactionLayers, overlayLayers } from '@/lib/map-style';
import { pointLabel, pointLabelLayer } from '@/lib/point-labels';
import { PlaceCard, type PlaceSelection } from './PlaceCard';

let protocolAdded = false;
function ensureProtocol() {
  if (protocolAdded) return;
  maplibregl.setWorkerUrl(workerUrl);
  maplibregl.addProtocol('pmtiles', new Protocol().tile);
  protocolAdded = true;
}

const BASEMAP: Record<ThemeName, string> = {
  light: import.meta.env.VITE_BASEMAP_LIGHT || 'https://tiles.openfreemap.org/styles/positron',
  dark: import.meta.env.VITE_BASEMAP_DARK || 'https://tiles.openfreemap.org/styles/dark',
};
// Toronto, Mississauga and Brampton fill the first view; Durham Region sits just east of it (Phase 2).
export const GTA_BOUNDS: [number, number, number, number] = [-79.88, 43.47, -78.85, 43.92];
const MOBILE_VIEW = { center: [-79.48, 43.64] as [number, number], zoom: 9.4 };

function blankStyle(theme: ThemeName): StyleSpecification {
  return { version: 8, sources: {}, layers: [{ id: 'bg', type: 'background', paint: { 'background-color': theme === 'dark' ? '#14171c' : '#eef0f3' } }] };
}

export interface HoverInfo {
  id: string;
  name: string;
  unit: string;
  city: string;
  props: Record<string, unknown>;
  x: number;
  y: number;
}

export interface MapViewProps {
  meta: Meta;
  theme: ThemeName;
  active: LayerMeta | 'match';
  priorities: Record<string, number>;
  overlays: string[];
  selectedId: string | null;
  compareIds: string[];
  pin: { lat: number; lng: number } | null;
  initialView: { center: [number, number]; zoom: number } | null;
  focus: { bbox?: [number, number, number, number]; center?: [number, number]; zoom?: number; key: string } | null;
  reducedMotion: boolean;
  onHover: (h: HoverInfo | null) => void;
  onSelect: (id: string | null, props?: Record<string, unknown>) => void;
  onMove: (center: [number, number], zoom: number) => void;
  onError: () => void;
}

const OUR_SOURCES = ['areas', 'points', 'overlays', 'heat'] as const;

export function MapView(props: MapViewProps) {
  const container = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const propsRef = useRef(props);
  propsRef.current = props;
  const [styleReady, setStyleReady] = useState(0);
  // Development application under the pointer (overlay points carry a one-line label; Phase 2 P2-5).
  const [pointTip, setPointTip] = useState<{ label: string; x: number; y: number } | null>(null);
  // The point whose details card is open (D-183).
  const [place, setPlace] = useState<PlaceSelection | null>(null);
  const placeRef = useRef(setPlace);
  const hoverRef = useRef<{ source: string; sourceLayer: string; id: string | number } | null>(null);
  const pinMarker = useRef<maplibregl.Marker | null>(null);
  // True between a style's load event and the next setStyle (isStyleLoaded() also waits for tiles).
  const styleLoaded = useRef(false);

  // Create the map once.
  useEffect(() => {
    ensureProtocol();
    const p = propsRef.current;
    const narrow = container.current!.clientWidth < 640;
    let map: maplibregl.Map;
    try {
      map = new maplibregl.Map({
        container: container.current!,
        style: BASEMAP[p.theme] === 'none' ? blankStyle(p.theme) : BASEMAP[p.theme],
        // Phones can't fit both cities legibly, so they open on the core of the two; wider screens fit both.
        bounds: p.initialView || narrow ? undefined : GTA_BOUNDS,
        center: p.initialView?.center ?? (narrow ? MOBILE_VIEW.center : undefined),
        zoom: p.initialView?.zoom ?? (narrow ? MOBILE_VIEW.zoom : undefined),
        minZoom: 7,
        maxZoom: 16,
        maxBounds: [-81.2, 43.0, -77.9, 44.9],
        attributionControl: { compact: true },
        fadeDuration: p.reducedMotion ? 0 : 200,
        // v6 slices vector tiles past their maxzoom by default; keep v5 overscaling so hover and click hits match.
        zoomLevelsToOverscale: undefined,
      });
    } catch {
      p.onError();
      return;
    }
    mapRef.current = map;
    if (import.meta.env.DEV) (window as unknown as { __atlasMap?: maplibregl.Map }).__atlasMap = map;
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'bottom-right');
    map.on('style.load', () => {
      styleLoaded.current = true;
      setStyleReady((n) => n + 1);
    });
    map.on('error', (e) => {
      // A missing basemap tile is not fatal; a failed style load is.
      if (!map.isStyleLoaded() && (e.error as { status?: number } | undefined)?.status !== 404 && !map.getStyle()?.layers?.length) propsRef.current.onError();
    });
    map.on('load', () => {
      // Start with the attribution collapsed to its (i) button on small screens.
      if (window.innerWidth < 768) container.current?.querySelector('.maplibregl-ctrl-attrib')?.classList.remove('maplibregl-compact-show');
    });
    map.on('moveend', () => {
      const c = map.getCenter();
      propsRef.current.onMove([c.lng, c.lat], map.getZoom());
    });

    const hitLayers = CLICKABLE.map((u) => `hit-${u}`);
    /** The named point under the pointer, if any (private ring first: it is drawn on top), with its hover text. */
    const pointFeatureAt = (p: maplibregl.PointLike): { f: MapGeoJSONFeature; label: string } | null => {
      const layers = ['pts-private', 'pts-halo', 'pts-cafe'].filter((l) => map.getLayer(l));
      const f = layers.length ? map.queryRenderedFeatures(p, { layers })[0] : undefined;
      const label = f ? pointLabel(f.properties as Record<string, unknown>) : null;
      return f && label ? { f, label } : null;
    };
    const pointAt = (p: maplibregl.PointLike): string | null => pointFeatureAt(p)?.label ?? null;
    const setHover = (f: MapGeoJSONFeature | null) => {
      const prev = hoverRef.current;
      if (prev) map.setFeatureState(prev, { hover: false });
      hoverRef.current = f && f.id !== undefined ? { source: 'areas', sourceLayer: f.sourceLayer!, id: f.id } : null;
      if (hoverRef.current) map.setFeatureState(hoverRef.current, { hover: true });
    };
    map.on('mousemove', (e) => {
      const dev = map.getLayer('ov-devapps') ? map.queryRenderedFeatures(e.point, { layers: ['ov-devapps'] })[0] : undefined;
      if (dev) {
        if (hoverRef.current) setHover(null);
        propsRef.current.onHover(null);
        map.getCanvas().style.cursor = 'default';
        setPointTip({ label: String(dev.properties.label ?? ''), x: e.point.x, y: e.point.y });
        return;
      }
      // Schools, child care centres and the other points of the active layer name themselves on hover (D-182);
      // private schools (hollow rings, D-180) say so, so they are never mistaken for public ones.
      const pt = pointAt(e.point);
      if (pt) {
        if (hoverRef.current) setHover(null);
        propsRef.current.onHover(null);
        map.getCanvas().style.cursor = 'default';
        setPointTip({ label: pt, x: e.point.x, y: e.point.y });
        return;
      }
      setPointTip(null);
      const layers = hitLayers.filter((l) => map.getLayer(l));
      const f = layers.length ? map.queryRenderedFeatures(e.point, { layers })[0] : undefined;
      if (!f) {
        if (hoverRef.current) setHover(null);
        map.getCanvas().style.cursor = '';
        propsRef.current.onHover(null);
        return;
      }
      if (!hoverRef.current || hoverRef.current.id !== f.id || hoverRef.current.sourceLayer !== f.sourceLayer) setHover(f);
      map.getCanvas().style.cursor = 'pointer';
      const pr = f.properties as Record<string, unknown>;
      // Data layer props (classes and percentiles) come from the visible data layer at this point.
      const dataF = map.queryRenderedFeatures(e.point).find((x) => x.layer.id.startsWith('data-fill-'));
      propsRef.current.onHover({ id: String(pr.id), name: String(pr.name), unit: String(pr.unit ?? f.sourceLayer), city: String(pr.city), props: { ...pr, ...(dataF?.properties ?? {}) }, x: e.point.x, y: e.point.y });
    });
    map.on('mouseout', () => {
      setPointTip(null);
      setHover(null);
      propsRef.current.onHover(null);
    });
    map.on('movestart', () => setPointTip(null));
    map.on('click', (e) => {
      // A click or tap on a point (or a development application) opens its details card instead of the area (D-183).
      const pt = pointFeatureAt(e.point);
      const dev = !pt && map.getLayer('ov-devapps') ? map.queryRenderedFeatures(e.point, { layers: ['ov-devapps'] })[0] : undefined;
      if (pt || dev) {
        const pr = ((pt?.f ?? dev)!.properties ?? {}) as Record<string, unknown>;
        setPointTip(null);
        placeRef.current({ id: String(pr.id ?? ''), type: pt ? String(pr.type ?? '') : 'dev_app', name: String(pt ? (pr.name ?? '') : (pr.label ?? '')), sub: pr.sub });
        return;
      }
      setPointTip(null);
      placeRef.current(null);
      const layers = hitLayers.filter((l) => map.getLayer(l));
      const f = layers.length ? map.queryRenderedFeatures(e.point, { layers })[0] : undefined;
      // A district has no panel: clicking it zooms in to its neighbourhoods (D-176).
      if (f && f.sourceLayer === 'district') {
        const dz = districtUntil(propsRef.current.meta, propsRef.current.active) ?? 10;
        map.easeTo({ center: e.lngLat, zoom: Math.max(map.getZoom(), dz + 0.4), duration: propsRef.current.reducedMotion ? 0 : 600 });
        propsRef.current.onHover(null);
        return;
      }
      propsRef.current.onSelect(f ? String(f.properties.id) : null, f?.properties as Record<string, unknown> | undefined);
    });
    return () => {
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // The card belongs to the points on screen: close it when the layer or overlays change.
  const layerKey = `${props.active === 'match' ? 'match' : props.active.id}|${props.overlays.join(',')}`;
  useEffect(() => setPlace(null), [layerKey]);

  // Theme: swap the basemap; our layers are re-added on style.load.
  const themeRef = useRef(props.theme);
  useEffect(() => {
    const map = mapRef.current;
    if (!map || themeRef.current === props.theme) return;
    themeRef.current = props.theme;
    styleLoaded.current = false;
    map.setStyle(BASEMAP[props.theme] === 'none' ? blankStyle(props.theme) : BASEMAP[props.theme]);
  }, [props.theme]);

  // Sources + layers. Rebuilt when the style, active layer, weights, overlays or selection change; geometry is cached.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || styleReady === 0 || !styleLoaded.current) return;
    const { meta, theme, active, priorities, overlays, selectedId, compareIds } = props;
    const origin = window.location.origin;
    for (const s of OUR_SOURCES) {
      if (!map.getSource(s)) map.addSource(s, { type: 'vector', url: `pmtiles://${origin}${meta.tiles[s]}`, attribution: s === 'areas' ? 'City of Toronto, City of Mississauga, Ontario, Statistics Canada, Peel Police, CMHC, © OpenStreetMap contributors' : undefined });
    }
    if (map.hasImage('atlas-hatch')) map.removeImage('atlas-hatch');
    map.addImage('atlas-hatch', hatchImage(theme));
    for (const l of map.getStyle().layers) if (/^(data-|hit-|state-|ov-|sel-|pts-)/.test(l.id)) map.removeLayer(l.id);
    const firstSymbol = map.getStyle().layers.find((l) => l.type === 'symbol')?.id;
    const add = (l: LayerSpecification, before?: string) => map.addLayer(l, before && map.getLayer(before) ? before : undefined);
    for (const l of dataLayers(meta, active, priorities, theme)) add(l, firstSymbol);
    for (const l of overlayLayers(meta, overlays, theme)) add(l, firstSymbol);
    for (const l of interactionLayers(meta, theme, active)) add(l, firstSymbol);
    const n = MAP_NEUTRAL[theme];
    const highlight = [selectedId, ...compareIds].filter(Boolean) as string[];
    for (const u of CLICKABLE) {
      add({ id: `sel-${u}`, type: 'line', source: 'areas', 'source-layer': u, filter: ['in', ['get', 'id'], ['literal', highlight]],
        paint: { 'line-color': n.selected, 'line-width': ['case', ['==', ['get', 'id'], selectedId ?? ''], 3, 2], 'line-dasharray': ['case', ['==', ['get', 'id'], selectedId ?? ''], ['literal', [1, 0]], ['literal', [2, 1]]] } } as LayerSpecification);
    }
    const pointTypes = POINT_TYPES[active === 'match' ? 'match' : active.id];
    if (pointTypes) {
      const ink = theme === 'dark' ? '#e5e7eb' : '#1f2937';
      const paper = theme === 'dark' ? '#0f1115' : '#ffffff';
      add({ id: 'pts-halo', type: 'circle', source: 'points', 'source-layer': 'points', minzoom: 12,
        filter: ['all', ['in', ['get', 'type'], ['literal', pointTypes]], ['!', ['in', ['get', 'type'], ['literal', ['private_school', 'cafe']]]]],
        // Clinics and health centres are smaller than the hospitals they sit beside (D-184).
        paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 12, ['match', ['get', 'type'], ['clinic', 'health_centre'], 2, 3], 16, ['match', ['get', 'type'], ['clinic', 'health_centre'], 5, 7]],
          'circle-color': ink, 'circle-stroke-color': paper, 'circle-stroke-width': 1.5 } } as LayerSpecification);
      // Cafés and restaurants are many: smaller dots, from zoom 14 only (D-184).
      if (pointTypes.includes('cafe')) {
        add({ id: 'pts-cafe', type: 'circle', source: 'points', 'source-layer': 'points', minzoom: 14, filter: ['==', ['get', 'type'], 'cafe'],
          paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 14, 2.5, 16, 4.5], 'circle-color': ink, 'circle-stroke-color': paper, 'circle-stroke-width': 1 } } as LayerSpecification);
      }
      // Private schools: a hollow ring (same ink, no new colour), so filled dots stay the public schools with EQAO.
      if (pointTypes.includes('private_school')) {
        add({ id: 'pts-private', type: 'circle', source: 'points', 'source-layer': 'points', minzoom: 12, filter: ['==', ['get', 'type'], 'private_school'],
          paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 12, 3, 16, 6], 'circle-color': paper, 'circle-stroke-color': ink, 'circle-stroke-width': 2 } } as LayerSpecification);
      }
      // Names beside the points from zoom 14 (D-182), when the basemap has glyphs to draw text with.
      const label = pointLabelLayer(map.getStyle(), pointTypes, theme);
      if (label) add(label);
    }
  }, [styleReady, props.meta, props.theme, props.active, props.priorities, props.overlays, props.selectedId, props.compareIds]); // eslint-disable-line react-hooks/exhaustive-deps

  // Fly to a search result or a selected area.
  useEffect(() => {
    const map = mapRef.current;
    const f = props.focus;
    if (!map || !f) return;
    const opts = { duration: props.reducedMotion ? 0 : 900, padding: { top: 90, bottom: 160, left: 40, right: window.innerWidth >= 1024 ? 440 : 40 } };
    if (f.bbox) map.fitBounds([[f.bbox[0], f.bbox[1]], [f.bbox[2], f.bbox[3]]], { ...opts, maxZoom: 13 });
    else if (f.center) map.flyTo({ center: f.center, zoom: f.zoom ?? 15, duration: opts.duration, padding: opts.padding });
  }, [props.focus?.key]); // eslint-disable-line react-hooks/exhaustive-deps

  // Search pin.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    pinMarker.current?.remove();
    pinMarker.current = null;
    if (props.pin) {
      const el = document.createElement('div');
      el.className = 'atlas-pin';
      el.setAttribute('aria-hidden', 'true');
      pinMarker.current = new maplibregl.Marker({ element: el, anchor: 'bottom' }).setLngLat([props.pin.lng, props.pin.lat]).addTo(map);
    }
  }, [props.pin?.lat, props.pin?.lng]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="absolute inset-0">
      <div ref={container} className="h-full w-full" role="application" aria-label="Map of Toronto, Mississauga, Brampton and Durham Region. Use arrow keys to pan and plus or minus to zoom." />
      {place && <PlaceCard sel={place} meta={props.meta} onClose={() => setPlace(null)} />}
      {pointTip && (
        <div role="tooltip" className="map-float pointer-events-none absolute z-30 max-w-[280px] px-3 py-2 text-[13px] leading-snug text-ds-text" style={{ left: Math.min(pointTip.x + 14, window.innerWidth - 290), top: pointTip.y + 14 }}>
          {pointTip.label}
        </div>
      )}
    </div>
  );
}

/** Point types drawn on top of each layer (zoom 12+). */
const POINT_TYPES: Record<string, string[]> = {
  l03: ['school', 'private_school'],
  l04: ['station'],
  l15: ['hospital', 'health_centre', 'clinic'],
  l16: ['grocery'],
  l17: ['park'],
  l18: ['library'],
  // Everyday amenities (D-184): the places L19 counts that have no layer of their own; cafés only from zoom 14.
  l19: ['grocery', 'pharmacy', 'cafe'],
  l23: ['child_care'],
  l24: ['permit'],
};
