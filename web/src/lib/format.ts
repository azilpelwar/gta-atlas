const nf = (d: number) => new Intl.NumberFormat('en-CA', { maximumFractionDigits: d, minimumFractionDigits: 0 });

export function fmtNumber(v: number | null | undefined, digits = 0): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  return nf(digits).format(v);
}

export function fmtMoney(v: number): string {
  return new Intl.NumberFormat('en-CA', { style: 'currency', currency: 'CAD', maximumFractionDigits: 0 }).format(v);
}

export function fmtDistance(m: number | null | undefined): string {
  if (m === null || m === undefined) return '—';
  return m < 1000 ? `${Math.round(m / 10) * 10} m` : `${fmtNumber(m / 1000, 1)} km`;
}

/** Value plus the metric's unit: "45% of households", "$2,100 per month", "860 m", "+1.2 °C vs city average". */
export function fmtValue(v: number | null, unit: string, precision?: number): string {
  if (v === null || v === undefined) return '—';
  const digits = precision ?? (Math.abs(v) >= 100 ? 0 : 1);
  if (unit.startsWith('$')) {
    const rest = unit.slice(1).trim();
    return `${fmtMoney(v)}${rest && !/median|value|income/i.test(rest) ? ` ${rest}` : ''}`;
  }
  if (unit.startsWith('%')) return `${fmtNumber(v, digits)}%${unit.length > 1 ? ` ${unit.slice(1).trim()}` : ''}`;
  if (unit === 'm' || unit.startsWith('m to')) return fmtDistance(v);
  if (unit.startsWith('°C')) return `${v > 0 ? '+' : ''}${fmtNumber(v, 1)} °C${unit.length > 2 ? ` ${unit.slice(2).trim()}` : ''}`;
  return `${fmtNumber(v, digits)} ${unit}`.trim();
}

/** Short form for tight spaces (legend breaks, compare cells): number and symbol only. */
export function fmtShort(v: number | null, unit: string, precision?: number): string {
  if (v === null || v === undefined) return '—';
  const digits = precision ?? (Math.abs(v) >= 100 ? 0 : 1);
  if (unit.startsWith('$')) return Math.abs(v) >= 10000 ? `$${fmtNumber(v / 1000, 0)}k` : fmtMoney(v);
  if (unit.startsWith('%')) return `${fmtNumber(v, digits)}%`;
  if (unit === 'm' || unit.startsWith('m to')) return fmtDistance(v);
  if (unit.startsWith('°C')) return `${v > 0 ? '+' : ''}${fmtNumber(v, 1)}°`;
  return fmtNumber(v, digits);
}

export const CITY_LABEL = { toronto: 'Toronto', mississauga: 'Mississauga' } as const;
export const UNIT_LABEL: Record<string, string> = {
  tor_nbhd: 'Neighbourhood',
  mis_area: 'Character area',
  ct: 'Census tract',
  peel_div: 'Police division',
  hex: 'Hex cell',
  cmhc_zone: 'Rental market zone',
};

/** "better than 62%" of the city's areas; the top area reads "best in city" rather than "better than 100%". */
export function fmtBetterThan(pct: number): string {
  const p = Math.round(pct);
  return p >= 100 ? 'best in city' : `better than ${p}%`;
}
