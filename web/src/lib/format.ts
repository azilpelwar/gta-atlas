import { LANG, LOCALE } from '@/lib/i18n';

const nf = (d: number) => new Intl.NumberFormat(LOCALE, { maximumFractionDigits: d, minimumFractionDigits: 0 });

export function fmtNumber(v: number | null | undefined, digits = 0): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  return nf(digits).format(v);
}

export function fmtMoney(v: number): string {
  return new Intl.NumberFormat(LOCALE, { style: 'currency', currency: 'CAD', maximumFractionDigits: 0 }).format(v);
}

export function fmtDistance(m: number | null | undefined): string {
  if (m === null || m === undefined) return '—';
  return m < 1000 ? `${Math.round(m / 10) * 10} m` : `${fmtNumber(m / 1000, 1)} km`;
}

/** Value plus the metric's unit: "45% of households", "$2,100 per month", "860 m", "+1.2 °C vs city average". */
export function fmtValue(v: number | null, unit: string, precision?: number): string {
  const p = fmtValueParts(v, unit, precision);
  return p.unit ? `${p.num} ${p.unit}` : p.num;
}

/**
 * fmtValue split into the figure and the words after it, so the panel can set the figure in medium-weight tabular
 * numerals and the unit in regular weight. `${num} ${unit}` is always the same string fmtValue returns.
 */
export function fmtValueParts(v: number | null, unit: string, precision?: number): { num: string; unit: string } {
  if (v === null || v === undefined) return { num: '—', unit: '' };
  const digits = precision ?? (Math.abs(v) >= 100 ? 0 : 1);
  if (unit.startsWith('$')) {
    const rest = unit.slice(1).trim();
    return { num: fmtMoney(v), unit: rest && !/median|value|income|médian|valeur|revenu/i.test(rest) ? rest : '' };
  }
  if (unit.startsWith('%')) return { num: pct(v, digits), unit: unit.slice(1).trim() };
  if (unit === 'm' || unit.startsWith('m to') || unit.startsWith('m jusqu')) {
    const d = fmtDistance(v);
    const at = d.lastIndexOf(' ');
    return { num: d.slice(0, at), unit: d.slice(at + 1) };
  }
  if (unit.startsWith('°C')) return { num: `${v > 0 ? '+' : ''}${fmtNumber(v, 1)}`, unit: `°C${unit.length > 2 ? ` ${unit.slice(2).trim()}` : ''}` };
  return { num: fmtNumber(v, digits), unit: unit.trim() };
}

/** Short form for tight spaces (legend breaks, compare cells): number and symbol only. */
export function fmtShort(v: number | null, unit: string, precision?: number): string {
  if (v === null || v === undefined) return '—';
  const digits = precision ?? (Math.abs(v) >= 100 ? 0 : 1);
  if (unit.startsWith('$')) return Math.abs(v) >= 10000 ? (LANG === 'fr' ? `${fmtNumber(v / 1000, 0)} k$` : `$${fmtNumber(v / 1000, 0)}k`) : fmtMoney(v);
  if (unit.startsWith('%')) return pct(v, digits);
  if (unit === 'm' || unit.startsWith('m to') || unit.startsWith('m jusqu')) return fmtDistance(v);
  if (unit.startsWith('°C')) return `${v > 0 ? '+' : ''}${fmtNumber(v, 1)}°`;
  return fmtNumber(v, digits);
}

/** French puts a (non-breaking) space before %. */
function pct(v: number, digits: number): string {
  return LANG === 'fr' ? `${fmtNumber(v, digits)}\u00a0%` : `${fmtNumber(v, digits)}%`;
}

export const CITIES = ['toronto', 'mississauga', 'brampton', 'durham'] as const;
export const CITY_LABEL: Record<(typeof CITIES)[number], string> =
  LANG === 'fr'
    ? { toronto: 'Toronto', mississauga: 'Mississauga', brampton: 'Brampton', durham: 'Région de Durham' }
    : { toronto: 'Toronto', mississauga: 'Mississauga', brampton: 'Brampton', durham: 'Durham Region' };
/** A city's main area unit (mirrors src/lib/cities.ts MAIN_UNITS on the API). */
export const MAIN_UNIT = { toronto: 'tor_nbhd', mississauga: 'mis_area', brampton: 'ct_area', durham: 'ct_area' } as const;
export const MAIN_UNITS: readonly string[] = ['tor_nbhd', 'mis_area', 'ct_area'];
export function isCity(s: string | null | undefined): s is keyof typeof CITY_LABEL {
  return !!s && (CITIES as readonly string[]).includes(s);
}
export const UNIT_LABEL: Record<string, string> =
  LANG === 'fr'
    ? { district: 'District', tor_nbhd: 'Quartier', mis_area: 'Secteur de caractère', ct_area: 'Secteur de recensement', ct: 'Secteur de recensement', peel_div: 'Division de police', hex: 'Cellule hexagonale', cmhc_zone: 'Zone du marché locatif' }
    : { district: 'District', tor_nbhd: 'Neighbourhood', mis_area: 'Character area', ct_area: 'Census tract', ct: 'Census tract', peel_div: 'Police division', hex: 'Hex cell', cmhc_zone: 'Rental market zone' };

/** "better than 62%" of the city's areas; the top area reads "best in city" rather than "better than 100%". */
export function fmtBetterThan(pct: number): string {
  const p = Math.round(pct);
  if (LANG === 'fr') return p >= 100 ? 'meilleur de la ville' : `mieux que ${p}\u00a0%`;
  return p >= 100 ? 'best in city' : `better than ${p}%`;
}
