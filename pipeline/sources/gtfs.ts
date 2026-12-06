/**
 * GTFS feeds → rapid transit stations and frequent stops (L13 transit, D-150).
 *
 * For each feed: every stop gets a mode from the routes that serve it (subway, lrt, streetcar, go, transitway,
 * bus), and a count of departures between 07:00 and 09:00 on one reference weekday (the first Tuesday on or after
 * today that the feed has service for). A stop is "frequent" with 8 or more departures in those two hours (a bus
 * or train every 15 minutes on average, all routes together). Only rapid-mode stops and frequent stops are kept.
 * Platforms with a parent station are merged into the station. The output CSV has the fixture's columns:
 * stop_id, stop_name, stop_lat, stop_lon, mode, frequent.
 */
import AdmZip from 'adm-zip';
import { parse as parseCsv } from 'csv-parse/sync';

export interface GtfsFeed {
  id: string;
  url: string;
  /** Stops whose name matches this pattern count as rapid transit (e.g. MiWay Transitway station platforms). */
  rapid_name_pattern?: string;
  rapid_mode?: string;
}

const RAPID = new Set(['subway', 'lrt', 'go', 'transitway']);
const RANK: Record<string, number> = { subway: 6, lrt: 5, go: 4, transitway: 3, streetcar: 2, bus: 1 };
export const FREQUENT_DEPARTURES = 8;
const WINDOW: [number, number] = [7 * 3600, 9 * 3600];

function table(zip: AdmZip, name: string): Record<string, string>[] {
  const entry = zip.getEntry(name);
  if (!entry) return [];
  return parseCsv(entry.getData().toString('utf8').replace(/^\uFEFF/, ''), { columns: true, skip_empty_lines: true, relax_column_count: true, trim: true }) as Record<string, string>[];
}

function ymd(d: Date): string {
  return d.toISOString().slice(0, 10).replace(/-/g, '');
}

/** Service ids running on the first Tuesday on/after `from` that has any service (searched up to 120 days ahead). */
export function activeServices(calendar: Record<string, string>[], dates: Record<string, string>[], from: Date): Set<string> {
  // A feed published for a future period: start the search at its first day.
  const starts = [...calendar.map((c) => c.start_date ?? ''), ...dates.map((d) => d.date ?? '')].filter((s) => /^\d{8}$/.test(s)).sort();
  let day = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate()));
  const first = starts[0];
  if (first && first > ymd(day)) day = new Date(Date.UTC(Number(first.slice(0, 4)), Number(first.slice(4, 6)) - 1, Number(first.slice(6, 8))));
  for (let i = 0; i < 120; i++, day = new Date(day.getTime() + 86_400_000)) {
    if (day.getUTCDay() !== 2) continue;
    const key = ymd(day);
    const on = new Set(calendar.filter((c) => c.tuesday === '1' && (c.start_date ?? '') <= key && key <= (c.end_date ?? '')).map((c) => c.service_id ?? ''));
    for (const d of dates) {
      if (d.date !== key) continue;
      if (d.exception_type === '1') on.add(d.service_id ?? '');
      if (d.exception_type === '2') on.delete(d.service_id ?? '');
    }
    on.delete('');
    if (on.size > 0) return on;
  }
  return new Set();
}

function seconds(t: string): number {
  const m = /^\s*(\d+):(\d\d):(\d\d)/.exec(t);
  return m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : -1;
}

function routeMode(r: Record<string, string>): string {
  const type = Number(r.route_type);
  // Extended route types (100–199 rail, 400–499 urban rail, 900 tram) are folded into the basic ones.
  if (type === 1 || (type >= 400 && type < 500)) return 'subway';
  if (type === 2 || (type >= 100 && type < 200)) return 'go';
  if (type === 0 || type === 900) return /^Line \d/i.test(r.route_long_name ?? '') ? 'lrt' : 'streetcar';
  return 'bus';
}

export interface StationRow { stop_id: string; stop_name: string; stop_lat: number; stop_lon: number; mode: string; frequent: 0 | 1 }

export function stationsFromGtfs(feed: GtfsFeed, zipBytes: Buffer, now = new Date()): StationRow[] {
  const zip = new AdmZip(zipBytes);
  const routes = new Map(table(zip, 'routes.txt').map((r) => [r.route_id ?? '', routeMode(r)]));
  const services = activeServices(table(zip, 'calendar.txt'), table(zip, 'calendar_dates.txt'), now);
  const trips = new Map(table(zip, 'trips.txt').map((t) => [t.trip_id ?? '', { mode: routes.get(t.route_id ?? '') ?? 'bus', on: services.has(t.service_id ?? '') }]));
  const stops = table(zip, 'stops.txt');
  const byId = new Map(stops.map((s) => [s.stop_id ?? '', s]));
  const keyOf = (id: string) => {
    const parent = byId.get(id)?.parent_station;
    return parent && byId.has(parent) ? parent : id;
  };
  const rapidName = feed.rapid_name_pattern ? new RegExp(feed.rapid_name_pattern) : null;

  const mode = new Map<string, string>();
  const departures = new Map<string, number>();
  // stop_times.txt is the big file (up to ~200 MB): scan it line by line instead of parsing it into objects.
  const entry = zip.getEntry('stop_times.txt');
  if (!entry) throw new Error(`${feed.id}: stop_times.txt missing`);
  const text = entry.getData().toString('utf8').replace(/^\uFEFF/, '');
  let pos = text.indexOf('\n');
  const header = text.slice(0, pos).replace(/\r$/, '').split(',').map((h) => h.trim().replace(/^"|"$/g, ''));
  const iTrip = header.indexOf('trip_id');
  const iStop = header.indexOf('stop_id');
  const iDep = header.indexOf('departure_time');
  if (iTrip < 0 || iStop < 0 || iDep < 0) throw new Error(`${feed.id}: stop_times.txt lacks trip_id/stop_id/departure_time`);
  while (pos >= 0 && pos < text.length) {
    const next = text.indexOf('\n', pos + 1);
    const line = text.slice(pos + 1, next < 0 ? text.length : next).replace(/\r$/, '');
    pos = next;
    if (!line) continue;
    const cols = line.includes('"') ? (parseCsv(line, { relax_quotes: true })[0] as string[]) : line.split(',');
    const trip = trips.get((cols[iTrip] ?? '').trim());
    if (!trip) continue;
    const key = keyOf((cols[iStop] ?? '').trim());
    const prev = mode.get(key);
    if (!prev || (RANK[trip.mode] ?? 0) > (RANK[prev] ?? 0)) mode.set(key, trip.mode);
    if (trip.on) {
      const t = seconds(cols[iDep] ?? '');
      if (t >= WINDOW[0] && t < WINDOW[1]) departures.set(key, (departures.get(key) ?? 0) + 1);
    }
  }

  const out: StationRow[] = [];
  for (const [key, m] of mode) {
    const s = byId.get(key);
    if (!s) continue;
    let stopMode = m;
    if (rapidName && (RANK[stopMode] ?? 0) < RANK.transitway! && rapidName.test(s.stop_name ?? '')) stopMode = feed.rapid_mode ?? 'transitway';
    const frequent = (departures.get(key) ?? 0) >= FREQUENT_DEPARTURES ? 1 : 0;
    if (!RAPID.has(stopMode) && !frequent) continue;
    const lat = Number(s.stop_lat);
    const lon = Number(s.stop_lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    out.push({ stop_id: `${feed.id}_${key}`, stop_name: (s.stop_name ?? '').trim(), stop_lat: lat, stop_lon: lon, mode: stopMode, frequent });
  }
  return out;
}

export function stationsCsv(rows: StationRow[]): string {
  const q = (v: unknown) => `"${String(v).replace(/"/g, '""')}"`;
  return ['stop_id,stop_name,stop_lat,stop_lon,mode,frequent', ...rows.map((r) => [r.stop_id, r.stop_name, r.stop_lat, r.stop_lon, r.mode, r.frequent].map(q).join(','))].join('\n') + '\n';
}
