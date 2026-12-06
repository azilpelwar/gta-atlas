/**
 * Language (docs/specs/PHASE-2.md P2-6). English is the default; French is chosen with ?lang=fr (kept in share
 * links) or the header switch, and remembered in localStorage. The language is fixed for the page's lifetime:
 * switching reloads, so every module-level string and number format agrees.
 */
import type { AreaRecord, CompareResponse, LayerMeta, Meta } from '@/api/types';

export type Lang = 'en' | 'fr';
const KEY = 'lang';

export function detectLang(search = typeof window === 'undefined' ? '' : window.location.search): Lang {
  const q = new URLSearchParams(search).get('lang');
  if (q === 'fr' || q === 'en') {
    try {
      localStorage.setItem(KEY, q);
    } catch {
      /* storage blocked: the URL still decides */
    }
    return q;
  }
  try {
    const saved = localStorage.getItem(KEY);
    if (saved === 'fr' || saved === 'en') return saved;
  } catch {
    /* storage blocked */
  }
  return 'en';
}

export const LANG: Lang = detectLang();
export const LOCALE = LANG === 'fr' ? 'fr-CA' : 'en-CA';

/** Inline copy for short labels that live next to their component: t('Hidden', 'Masqué'). */
export const t = (en: string, fr: string): string => (LANG === 'fr' ? fr : en);

/** Reloads the current page in the other language, keeping the map state in the URL. */
export function switchLang(to: Lang): void {
  try {
    localStorage.setItem(KEY, to);
  } catch {
    /* ignore */
  }
  const url = new URL(window.location.href);
  if (to === 'en') url.searchParams.delete('lang');
  else url.searchParams.set('lang', to);
  window.location.assign(url.toString());
}

interface FrenchLabels {
  layers: Record<string, { name: string; legend_label: string; tooltip_label: string; value_unit: string; caveat: string }>;
  overlays: Record<string, { name: string; caveat: string }>;
  chips: Record<string, string>;
  metrics: Record<string, { label: string; unit: string }>;
  breakdowns: Record<string, { label: string; unit: string }>;
}

// Metric id → French label and unit, filled when /meta is localized (area records arrive after /meta).
let metricFr: Record<string, { label: string; unit: string }> = {};
let breakdownFr: Record<string, { label: string; unit: string }> = {};

/** /meta with layer, overlay and chip text in the page language. Identity in English. */
export function localizeMeta(meta: Meta, lang: Lang = LANG): Meta {
  const fr = (meta as Meta & { i18n?: { fr?: FrenchLabels } }).i18n?.fr;
  if (lang !== 'fr' || !fr) return meta;
  const layers: LayerMeta[] = meta.layers.map((l) => {
    const t = fr.layers[l.id];
    return t ? { ...l, name: t.name, legend_label: t.legend_label, tooltip_label: t.tooltip_label, value_unit: t.value_unit, caveat: t.caveat || l.caveat } : l;
  });
  metricFr = { ...fr.metrics };
  for (const l of meta.layers) {
    const t = fr.layers[l.id];
    if (t) metricFr[l.metric] = { label: t.tooltip_label, unit: t.value_unit };
  }
  breakdownFr = fr.breakdowns;
  return {
    ...meta,
    layers,
    overlays: meta.overlays.map((o) => (fr.overlays[o.id] ? { ...o, name: fr.overlays[o.id]!.name, caveat: fr.overlays[o.id]!.caveat } : o)),
    chips: meta.chips.map((c) => (fr.chips[c.id] ? { ...c, name: fr.chips[c.id]! } : c)),
    cities: meta.cities?.map((c) => ({ ...c, label: cityLabel(c.id, 'fr') })),
  };
}

export function localizeArea(rec: AreaRecord, lang: Lang = LANG): AreaRecord {
  if (lang !== 'fr') return rec;
  const metrics = Object.fromEntries(
    Object.entries(rec.metrics).map(([k, m]) => [k, metricFr[k] ? { ...m, label: metricFr[k]!.label, unit: metricFr[k]!.unit } : m]),
  );
  const breakdowns = Object.fromEntries(
    Object.entries(rec.breakdowns).map(([k, b]) => [k, breakdownFr[k] ? { ...b, label: breakdownFr[k]!.label, unit: breakdownFr[k]!.unit } : b]),
  );
  return { ...rec, metrics, breakdowns };
}

export function localizeCompare(res: CompareResponse, lang: Lang = LANG): CompareResponse {
  return lang === 'fr' ? { ...res, areas: res.areas.map((a) => localizeArea(a, lang)) } : res;
}

const CITY_FR: Record<string, string> = { toronto: 'Toronto', mississauga: 'Mississauga', brampton: 'Brampton', durham: 'Région de Durham' };
const CITY_EN: Record<string, string> = { toronto: 'Toronto', mississauga: 'Mississauga', brampton: 'Brampton', durham: 'Durham Region' };

export function cityLabel(city: string, lang: Lang = LANG): string {
  return (lang === 'fr' ? CITY_FR : CITY_EN)[city] ?? city;
}
