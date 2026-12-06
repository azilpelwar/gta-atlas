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

/* ---------- Map colour ramps (project addition, SPEC.md §15 "Map colour ramps", D-118) ----------
 * Choropleth colour is data, not decoration. 5-step sequential ramps, colour-blind safe (no red/green pairs),
 * each with a light-map and a dark-map version: low values blend toward the basemap, high values stand out.
 */
export type RampName = 'blue' | 'heat' | 'match';

export const RAMPS: Record<RampName, Record<ThemeName, readonly [string, string, string, string, string]>> = {
  blue: {
    light: ['#e3eefc', '#a9cbf5', '#6aa2ea', '#2f6fd6', '#123f99'],
    dark: ['#1b2a45', '#21467e', '#2f68b8', '#5a95e3', '#a8cdfb'],
  },
  heat: {
    light: ['#fff3d6', '#fdd08a', '#f6a04d', '#d9622b', '#9c2f1a'],
    dark: ['#3a2a1a', '#6b3f1c', '#a65a24', '#e0843a', '#ffc27a'],
  },
  match: {
    light: ['#fde9a9', '#9fd08a', '#3fa29a', '#3a5f9e', '#3b2a73'],
    dark: ['#2e2456', '#33508e', '#2e8f8c', '#7cc77a', '#f4e08f'],
  },
};

/** No data and low confidence fills (low confidence also gets a hatch pattern). */
export const MAP_NEUTRAL: Record<ThemeName, { noData: string; lowConf: string; hatch: string; outline: string; selected: string }> = {
  light: { noData: '#d9dce2', lowConf: '#eceef2', hatch: '#8a909c', outline: '#ffffff', selected: '#2563eb' },
  dark: { noData: '#2b2f38', lowConf: '#23262e', hatch: '#6b7280', outline: '#0f1115', selected: '#60a5fa' },
};

export function rampFor(name: string, theme: ThemeName): readonly string[] {
  return (RAMPS as Record<string, Record<ThemeName, readonly string[]>>)[name]?.[theme] ?? RAMPS.blue[theme];
}
