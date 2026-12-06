/**
 * ISED National Broadband Data → one record per 2021 dissemination block (L22 internet, D-151).
 *
 * ISED publishes availability per pseudo-household (PHH) point, in two national files: the PHH points (location and
 * dwellings) and the PHH speeds (which speed tiers are available there). Both are joined on PHH_ID, kept inside the
 * GTA box, and summed per dissemination block: the share of dwellings where wired or wireless 50/10 Mbps is
 * available, at the dwelling-weighted centre of the block's points. Output columns match the fixture plus
 * `share_50_10` and `dwellings`.
 */
import AdmZip from 'adm-zip';

export interface Box { min_lat: number; max_lat: number; min_lng: number; max_lng: number }

/** Iterate the lines of a (possibly ~250 MB) CSV buffer without parsing it into objects. Fields are unquoted here. */
function* lines(buf: Buffer): Generator<string[]> {
  const text = buf.toString('utf8').replace(/^\uFEFF/, '');
  let start = 0;
  while (start < text.length) {
    let end = text.indexOf('\n', start);
    if (end < 0) end = text.length;
    const line = text.slice(start, end).replace(/\r$/, '');
    start = end + 1;
    if (line) yield line.split(',').map((c) => c.replace(/^"|"$/g, ''));
  }
}

function entry(zip: AdmZip, pattern: RegExp): AdmZip.IZipEntry {
  const e = zip.getEntries().find((x) => pattern.test(x.entryName));
  if (!e) throw new Error(`zip has no entry matching ${pattern}`);
  return e;
}

const LABEL: Record<string, string> = { '50_10': '50/10 Mbps or faster', '25_5': '25/5 Mbps', '10_2': '10/2 Mbps', '5_1': '5/1 Mbps', '<5_1': 'Under 5/1 Mbps' };

export function broadbandBlocksCsv(phhZip: Buffer, speedsZip: Buffer, box: Box, province = 'ON'): string {
  const phh = new Map<string, { lat: number; lng: number; dw: number; db: string }>();
  const points = lines(entry(new AdmZip(phhZip), new RegExp(`PHH-${province}\\.csv$`)).getData());
  const head = points.next().value ?? [];
  const col = (name: string) => head.indexOf(name);
  const [iId, iLat, iLng, iDw, iDb] = [col('PHH_ID'), col('Latitude'), col('Longitude'), col('TDwell2021_TLog2021'), col('DBUID_Ididu')];
  if ([iId, iLat, iLng, iDw, iDb].some((i) => i < 0)) throw new Error('PHH file lacks expected columns');
  for (const c of points) {
    const lat = Number(c[iLat]);
    const lng = Number(c[iLng]);
    const dw = Number(c[iDw]);
    if (!(lat >= box.min_lat && lat <= box.max_lat && lng >= box.min_lng && lng <= box.max_lng) || !(dw > 0)) continue;
    phh.set(c[iId] ?? '', { lat, lng, dw, db: c[iDb] ?? '' });
  }

  const speedsEntry = entry(new AdmZip(speedsZip), new RegExp(`PHH_Speeds_Current-PHH_Vitesses_Actuelles_${province}\\.csv$`));
  const year = String(speedsEntry.header.time.getFullYear());
  const blocks = new Map<string, { dw: number; ok: number; lat: number; lng: number; best: string }>();
  const rank = ['', '<5_1', '5_1', '10_2', '25_5', '50_10'];
  const speeds = lines(speedsEntry.getData());
  const sh = speeds.next().value ?? [];
  const [sId, s50, sMax] = [sh.indexOf('PHH_ID'), sh.indexOf('Combined_50_10_Combine'), sh.indexOf('Combined_Max_Threshold-Combine_Seuil_Max')];
  if (sId < 0 || s50 < 0) throw new Error('PHH speeds file lacks expected columns');
  for (const c of speeds) {
    const p = phh.get(c[sId] ?? '');
    if (!p) continue;
    const b = blocks.get(p.db) ?? { dw: 0, ok: 0, lat: 0, lng: 0, best: '' };
    b.dw += p.dw;
    if (c[s50] === '1') b.ok += p.dw;
    b.lat += p.lat * p.dw;
    b.lng += p.lng * p.dw;
    const m = sMax >= 0 ? (c[sMax] ?? '') : '';
    if (rank.indexOf(m) > rank.indexOf(b.best)) b.best = m;
    blocks.set(p.db, b);
  }
  const out = ['id,technology,lat,lng,max_down_mbps,meets_50_10,share_50_10,dwellings,year'];
  for (const [db, b] of [...blocks].sort(([a], [z]) => a.localeCompare(z))) {
    const share = Math.round((b.ok / b.dw) * 1000) / 10;
    out.push([`db_${db}`, `"Best available: ${LABEL[b.best] ?? 'unknown'}"`, (b.lat / b.dw).toFixed(6), (b.lng / b.dw).toFixed(6), '', share >= 50 ? 1 : 0, share, Math.round(b.dw * 10) / 10, year].join(','));
  }
  return out.join('\n') + '\n';
}
