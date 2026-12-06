/**
 * Design tokens for code that cannot use Tailwind classes (charts, canvas, inline SVG).
 * Copied to web/src/design/tokens.ts by /scaffold. Values mirror tokens.css: change both together.
 */

export type ThemeName = 'light' | 'dark';

export interface Palette {
  canvas: string;
  card: string;
  border: string;
  text: string;
  muted: string;
  accent: string;
  accentText: string;
  success: string;
  danger: string;
}

export const lightPalette: Palette = {
  canvas: '#f7f8fa',
  card: '#ffffff',
  border: '#e2e4e9',
  text: '#14161a',
  muted: '#5c6270',
  accent: '#2563eb',
  accentText: '#2563eb',
  success: '#047857',
  danger: '#b91c1c',
};

export const darkPalette: Palette = {
  canvas: '#0f1115',
  card: '#181b21',
  border: '#2a2e37',
  text: '#edeef0',
  muted: '#9a9fa8',
  accent: '#2563eb',
  accentText: '#60a5fa',
  success: '#10b981',
  danger: '#f87171',
};

export function getPalette(theme: ThemeName): Palette {
  return theme === 'dark' ? darkPalette : lightPalette;
}

/**
 * Chart series colours, in order: accent, then blue steps, then slate neutrals.
 * Never a rainbow. success/danger are for positive/negative meaning only, not for series.
 */
export const SERIES_COLORS = ['#2563eb', '#60a5fa', '#93c5fd', '#64748b', '#94a3b8', '#cbd5e1'] as const;

/** Tint a hex colour, e.g. for icon wells and soft washes: withAlpha(palette.accent, 0.1). */
export function withAlpha(hex: string, alpha: number): string {
  const raw = hex.replace('#', '');
  if (raw.length !== 6) return hex;
  const r = parseInt(raw.slice(0, 2), 16);
  const g = parseInt(raw.slice(2, 4), 16);
  const b = parseInt(raw.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

// ---- Theme plumbing (used by ThemeToggle and the pre-paint script in index.html) ----

export const THEME_STORAGE_KEY = 'theme';

export function readStoredTheme(): ThemeName | null {
  try {
    const v = window.localStorage.getItem(THEME_STORAGE_KEY);
    return v === 'light' || v === 'dark' ? v : null;
  } catch {
    return null;
  }
}

export function getSystemTheme(): ThemeName {
  return typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-color-scheme: dark)').matches
    ? 'dark'
    : 'light';
}

export function getAppliedTheme(): ThemeName {
  const v = typeof document !== 'undefined' ? document.documentElement.getAttribute('data-theme') : null;
  return v === 'light' || v === 'dark' ? v : getSystemTheme();
}

/** Set <html data-theme>, remember the choice, and notify non-React listeners (charts). */
export function applyTheme(theme: ThemeName): void {
  document.documentElement.setAttribute('data-theme', theme);
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // storage blocked: the choice lasts for this page view
  }
  window.dispatchEvent(new CustomEvent<ThemeName>('themechange', { detail: theme }));
}

/* ---------- Map colour ramps (project addition, SPEC.md §15 "Map colour ramps", D-118, D-157) ----------
 * Choropleth colour is data, not decoration. Each layer group has its own single-hue 5-step sequential ramp, so the
 * hue tells you which kind of layer is on; lightness alone carries the value, which keeps every ramp readable with
 * any colour vision deficiency (no red/green pairs inside a ramp). Score-vs-average layers use a diverging
 * purple–orange ramp. Each ramp has a light-map and a dark-map version: low values blend toward the basemap, high
 * values stand out. Blue is kept for UI chrome and the selected area only, so a selection never blends into data.
 */
export type RampName = 'safety' | 'schools' | 'transit' | 'people' | 'housing' | 'amenities' | 'environment' | 'diverging' | 'match';

type Ramp = readonly [string, string, string, string, string];

export const RAMPS: Record<RampName, Record<ThemeName, Ramp>> = {
  // Safety: red (ColorBrewer Reds).
  safety: {
    light: ['#fee5d9', '#fcae91', '#fb6a4a', '#de2d26', '#a50f15'],
    dark: ['#3d1c1c', '#6f2726', '#a8332d', '#e05a4a', '#ffa08c'],
  },
  // Schools and child care: purple (ColorBrewer Purples).
  schools: {
    light: ['#f2f0f7', '#cbc9e2', '#9e9ac8', '#756bb1', '#54278f'],
    dark: ['#28223d', '#3f3566', '#605197', '#8f7fcc', '#cbc0f5'],
  },
  // Getting around (transit, highway access): teal.
  transit: {
    light: ['#e0f3f0', '#a6dcd3', '#5fbfb0', '#23998a', '#00665c'],
    dark: ['#14302d', '#1b4d47', '#237167', '#3aa596', '#8ee0d2'],
  },
  // People (census): magenta (ColorBrewer RdPu).
  people: {
    light: ['#feebe2', '#fbb4b9', '#f768a1', '#c51b8a', '#7a0177'],
    dark: ['#3a1a2e', '#66234d', '#9a2f73', '#d25aa3', '#ffadd8'],
  },
  // Homes and costs: orange (ColorBrewer Oranges).
  housing: {
    light: ['#feedde', '#fdbe85', '#fd8d3c', '#e6550d', '#a63603'],
    dark: ['#3a2716', '#6a3d18', '#a5561c', '#e07a2e', '#ffbd7a'],
  },
  // Everyday amenities (groceries, parks, health, libraries): green (ColorBrewer Greens).
  amenities: {
    light: ['#edf8e9', '#bae4b3', '#74c476', '#31a354', '#006d2c'],
    dark: ['#17301b', '#1f4d27', '#2c7437', '#4fa65a', '#a2dea3'],
  },
  // Environment and hazards (noise, flood): brown.
  environment: {
    light: ['#f6efe6', '#e0c9a6', '#c49a6c', '#93683c', '#5c3d1e'],
    dark: ['#2f2820', '#4f4030', '#7a5f40', '#ad8a5e', '#e3c9a0'],
  },
  // Score vs average (heat: cooler ← city average → hotter): ColorBrewer PuOr, purple low, orange high.
  diverging: {
    light: ['#5e3c99', '#b2abd2', '#f5ecdf', '#fdb863', '#e66101'],
    dark: ['#b9a6ea', '#6f5fa6', '#4a4540', '#b07330', '#ffa452'],
  },
  match: {
    light: ['#fde9a9', '#9fd08a', '#3fa29a', '#3a5f9e', '#3b2a73'],
    dark: ['#2e2456', '#33508e', '#2e8f8c', '#7cc77a', '#f4e08f'],
  },
};

/** Ramp names the layer config may use (pipeline/config.ts checks against the same list). */
export const RAMP_NAMES = Object.keys(RAMPS) as RampName[];

/** No data and low confidence fills (low confidence also gets a hatch pattern). */
export const MAP_NEUTRAL: Record<ThemeName, { noData: string; lowConf: string; hatch: string; outline: string; selected: string }> = {
  light: { noData: '#d9dce2', lowConf: '#eceef2', hatch: '#8a909c', outline: '#ffffff', selected: '#2563eb' },
  dark: { noData: '#2b2f38', lowConf: '#23262e', hatch: '#6b7280', outline: '#0f1115', selected: '#60a5fa' },
};

export function rampFor(name: string, theme: ThemeName): readonly string[] {
  return (RAMPS as Record<string, Record<ThemeName, readonly string[]>>)[name]?.[theme] ?? RAMPS.people[theme];
}
