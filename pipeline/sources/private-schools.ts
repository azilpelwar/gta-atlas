/**
 * Ontario private schools (D-180). Two Ministry of Education tables on data.ontario.ca, joined by School Number:
 * - Private School Location List (XLSX): one row per site, with latitude and longitude.
 * - Private school contact information (CSV): the school's website and whether it offers OSSD credits.
 * Ontario publishes no tuition or fees for private schools, so the website is shown as the place to find them.
 * Online-only and summer-only schools are left out: the map shows places a family could send a child all year.
 */

export interface PrivateSchoolRow {
  id: string;
  name: string;
  level: string;
  program: string;
  ossd: string;
  address: string;
  city: string;
  postal_code: string;
  website: string;
  lat: number;
  lng: number;
}

export interface Box { min_lat: number; max_lat: number; min_lng: number; max_lng: number }

const LEVEL: Record<string, string> = { elementary: 'elementary', secondary: 'secondary', 'elem/sec': 'elementary and secondary' };
const EXCLUDED_PROGRAM = /^online only$/i;
const EXCLUDED_CONDITION = /^summer$/i;

/** Reads a column by header name, ignoring case and stray spaces (the file has "School Special Condition Type "). */
function getter(row: Record<string, string>): (name: string) => string {
  const byNorm = new Map(Object.entries(row).map(([k, v]) => [k.toLowerCase().replace(/\s+/g, ' ').trim(), String(v ?? '').trim()]));
  return (name) => byNorm.get(name.toLowerCase()) ?? '';
}

/**
 * The school's own site as a safe absolute https URL, or '' when the value is not a plain web address
 * (the field is free text: "www.x.ca", "x.ca/", "http://x.ca", sometimes an email or "N/A").
 */
export function normalizeWebsite(raw: string): string {
  const s = raw.trim().replace(/\s+/g, '');
  if (!s || s.includes('@') || s.length > 200) return '';
  const withScheme = /^https?:\/\//i.test(s) ? s : `https://${s}`;
  try {
    const u = new URL(withScheme);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return '';
    if (u.username || u.password || u.port) return '';
    if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(u.hostname) || !/[a-z]{2,}$/i.test(u.hostname)) return '';
    u.hash = '';
    return u.toString();
  } catch {
    return '';
  }
}

export function privateSchoolRows(locations: Record<string, string>[], contacts: Record<string, string>[], box: Box): PrivateSchoolRow[] {
  const contactByNo = new Map<string, Record<string, string>>();
  for (const c of contacts) {
    const no = getter(c)('school number');
    if (no) contactByNo.set(no, c);
  }
  const out: PrivateSchoolRow[] = [];
  const seen = new Set<string>();
  for (const r of locations) {
    const g = getter(r);
    const no = g('school number');
    const name = g('school name');
    const lat = Number(g('latitude'));
    const lng = Number(g('longitude'));
    if (!no || !name || !Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    if (lat < box.min_lat || lat > box.max_lat || lng < box.min_lng || lng > box.max_lng) continue;
    const program = g('program type');
    if (EXCLUDED_PROGRAM.test(program) || EXCLUDED_CONDITION.test(g('school special condition type'))) continue;
    // A school may list several sites under one number: the id adds the postal code and street number.
    const postal = g('postal code').toUpperCase().replace(/\s+/g, '');
    const id = [no, postal, g('street number')].filter(Boolean).join('-');
    if (seen.has(id)) continue;
    seen.add(id);
    const contact = contactByNo.get(no);
    const cg = contact ? getter(contact) : () => '';
    const street = [g('street number') + g('street number suffix'), g('street name'), g('street type')].filter(Boolean).join(' ');
    out.push({
      id,
      name,
      level: LEVEL[g('school level').toLowerCase()] ?? g('school level').toLowerCase(),
      program,
      ossd: /offers credits/i.test(cg('ossd credits offered')) ? 'yes' : contact ? 'no' : '',
      address: g('suite') ? `${g('suite')}-${street}` : street,
      city: g('city'),
      postal_code: postal.length === 6 ? `${postal.slice(0, 3)} ${postal.slice(3)}` : postal,
      website: normalizeWebsite(cg('school website')),
      lat: Math.round(lat * 1e6) / 1e6,
      lng: Math.round(lng * 1e6) / 1e6,
    });
  }
  return out.sort((a, b) => a.id.localeCompare(b.id));
}

export function privateSchoolsCsv(rows: PrivateSchoolRow[]): string {
  const header: (keyof PrivateSchoolRow)[] = ['id', 'name', 'level', 'program', 'ossd', 'address', 'city', 'postal_code', 'website', 'lat', 'lng'];
  const q = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  return [header.join(','), ...rows.map((r) => header.map((h) => q(r[h])).join(','))].join('\n') + '\n';
}
