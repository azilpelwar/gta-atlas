/**
 * Cities the atlas covers and their main area units (SPEC.md §3, docs/specs/PHASE-2.md §3.1). One list for the
 * API and the pipeline; the web app mirrors it in web/src/lib/format.ts.
 */
export const CITIES = ['toronto', 'mississauga', 'brampton', 'durham'] as const;
export type City = (typeof CITIES)[number];

export const CITY_LABEL: Record<City, string> = {
  toronto: 'Toronto',
  mississauga: 'Mississauga',
  brampton: 'Brampton',
  durham: 'Durham Region',
};

/** Units that are a city's main areas: shown at city zoom, searchable, with area pages, compared with each other. */
export const MAIN_UNITS = ['tor_nbhd', 'mis_area', 'ct_area'] as const;

export const UNIT_LABEL: Record<string, string> = {
  tor_nbhd: 'Toronto neighbourhood',
  mis_area: 'Mississauga area',
  ct_area: 'census tract',
  ct: 'census tract',
};

/** "Brampton census tract", "Toronto neighbourhood". */
export function areaKindLabel(unit: string, city: string): string {
  if (unit === 'ct_area') return `${CITY_LABEL[city as City] ?? city} area (census tract)`;
  return UNIT_LABEL[unit] ?? unit;
}

export function emptyByCity<T>(make: () => T): Record<City, T> {
  return Object.fromEntries(CITIES.map((c) => [c, make()])) as Record<City, T>;
}
