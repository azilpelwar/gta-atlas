/** OpenStreetMap via Overpass JSON (`out geom` for ways, `out center` accepted for POI ways). */
import { readFile } from 'node:fs/promises';
import type { PoiRow, ShapeRow } from './parse.js';

interface OsmElement {
  type: 'node' | 'way' | 'relation';
  id: number;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  geometry?: { lat: number; lon: number }[];
  tags?: Record<string, string>;
}

/** Plain-text OSM tags kept for the place card (D-183). Websites only as http(s) URLs; nothing personal. */
export function osmDetails(tags: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  // Control characters become spaces (OSM values are free text).
  const clip = (v: string | undefined, n = 200) => (v ? [...v].map((c) => (c.charCodeAt(0) < 32 ? ' ' : c)).join('').trim().slice(0, n) : '');
  const address = [clip(tags['addr:housenumber'], 20), clip(tags['addr:street'], 120)].filter(Boolean).join(' ');
  if (address) out.address = address;
  if (clip(tags.opening_hours)) out.opening_hours = clip(tags.opening_hours);
  const web = clip(tags.website ?? tags['contact:website'], 300);
  if (/^https?:\/\/[^\s"'<>@]+$/i.test(web)) out.website = web;
  if (clip(tags.operator, 120)) out.operator = clip(tags.operator, 120);
  if (tags.wheelchair && /^(yes|no|limited)$/.test(tags.wheelchair)) out.wheelchair = tags.wheelchair;
  if (clip(tags.cuisine, 80)) out.cuisine = clip(tags.cuisine, 80).replace(/;/g, ', ').replace(/_/g, ' ');
  return out;
}

export function classifyPoi(tags: Record<string, string>): string | null {
  if (tags.shop && /^(supermarket|grocery|greengrocer)$/.test(tags.shop)) return 'grocery';
  if (tags.amenity === 'pharmacy') return 'pharmacy';
  if (tags.amenity && /^(cafe|restaurant|fast_food)$/.test(tags.amenity)) return 'cafe';
  if (tags.amenity === 'clinic' || tags.amenity === 'doctors') return 'clinic';
  if (tags.healthcare === 'centre') return 'health_centre';
  if (tags.amenity === 'library') return 'library';
  if (tags.amenity === 'community_centre' || tags.community_centre === 'yes') return 'community_centre';
  if (tags.highway === 'motorway_junction') return 'onramp';
  // Named places (suburbs, neighbourhoods, villages): used only to name census tracts (D-158), never counted.
  if (tags.place && /^(suburb|neighbourhood|quarter|village|hamlet)$/.test(tags.place) && tags.name) return 'place';
  return null;
}

const inBox = (lng: number, lat: number) => lng > -80.5 && lng < -78.5 && lat > 43.2 && lat < 44.4;

export async function parseOverpass(file: string): Promise<{ pois: PoiRow[]; overlays: ShapeRow[]; parks: ShapeRow[]; invalid: number }> {
  const json = JSON.parse(await readFile(file, 'utf8')) as { elements?: OsmElement[] };
  if (!Array.isArray(json.elements)) throw new Error('not an Overpass JSON response');
  const pois: PoiRow[] = [];
  const overlays: ShapeRow[] = [];
  const parks: ShapeRow[] = [];
  let invalid = 0;
  const seen = new Set<string>();
  for (const el of json.elements) {
    const tags = el.tags ?? {};
    const id = `osm:${el.type[0]}${el.id}`;
    if (seen.has(id)) continue;
    seen.add(id);
    const geom = el.geometry?.map((p) => [p.lon, p.lat] as [number, number]) ?? [];
    if (el.type === 'way' && (tags.highway === 'motorway' || (tags.railway === 'rail' && !tags.service))) {
      if (geom.length < 2) {
        invalid++;
        continue;
      }
      overlays.push({ type: tags.highway === 'motorway' ? 'highway' : 'rail', id, name: tags.ref ? `${tags.ref}${tags.name ? ` (${tags.name})` : ''}` : (tags.name ?? (tags.railway ? 'Rail line' : 'Highway')), geometry: { type: 'LineString', coordinates: geom }, attrs: {} });
      continue;
    }
    if (el.type === 'way' && tags.leisure === 'park') {
      if (geom.length >= 4 && geom[0]![0] === geom.at(-1)![0] && geom[0]![1] === geom.at(-1)![1]) {
        parks.push({ type: 'parks', id, name: tags.name ?? 'Park', geometry: { type: 'Polygon', coordinates: [geom] }, attrs: {} });
      }
      continue;
    }
    const type = classifyPoi(tags);
    if (!type) continue;
    const lng = el.lon ?? el.center?.lon ?? geom[0]?.[0];
    const lat = el.lat ?? el.center?.lat ?? geom[0]?.[1];
    if (lng === undefined || lat === undefined || !inBox(lng, lat)) {
      invalid++;
      continue;
    }
    pois.push({ type, id, name: tags.name ?? tags.brand ?? (type === 'onramp' ? 'Highway on-ramp' : type), lng, lat, attrs: { ...osmDetails(tags), ...(type === 'cafe' && tags.amenity ? { category: tags.amenity } : {}) } });
  }
  return { pois, overlays, parks, invalid };
}

/** Overpass QL for the GTA box: everything parseOverpass understands. */
// South, west, north, east: Toronto, Peel and Durham Region (Phase 2 widened it east and north for Durham).
export function overpassQuery(bbox = '43.40,-80.10,44.60,-78.40'): string {
  return `[out:json][timeout:300];
(
  nwr["shop"~"^(supermarket|grocery|greengrocer)$"](${bbox});
  nwr["amenity"~"^(pharmacy|cafe|restaurant|fast_food|clinic|doctors|library|community_centre)$"](${bbox});
  nwr["healthcare"="centre"](${bbox});
  node["highway"="motorway_junction"](${bbox});
  node["place"~"^(suburb|neighbourhood|quarter|village|hamlet)$"]["name"](${bbox});
);
out center tags;
(
  way["highway"="motorway"](${bbox});
  way["railway"="rail"][!"service"](${bbox});
  way["leisure"="park"](${bbox});
);
out geom tags;`;
}
