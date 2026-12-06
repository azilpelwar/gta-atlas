import { describe, expect, it } from 'vitest';
import en from '@/strings.en.json';
import fr from '@/strings.fr.json';
import { META } from '@/test/render';
import type { AreaRecord, Meta } from '@/api/types';
import { cityLabel, detectLang, localizeArea, localizeMeta } from './i18n';

/** Every key path in a strings file ("panel.close", "pages.about.body[]"). */
function keys(o: unknown, prefix = ''): string[] {
  if (Array.isArray(o)) return [`${prefix}[]`, ...o.flatMap((x) => (typeof x === 'object' && x ? keys(x, `${prefix}[]`) : []))];
  if (o && typeof o === 'object') return Object.entries(o).flatMap(([k, v]) => keys(v, prefix ? `${prefix}.${k}` : k));
  return [prefix];
}
const placeholders = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join(',');

describe('French strings (P2-6)', () => {
  it('have exactly the same keys as the English file', () => {
    expect(new Set(keys(fr))).toEqual(new Set(keys(en)));
  });
  it('keep every {placeholder} of the English text', () => {
    const walk = (a: unknown, b: unknown, path: string) => {
      if (typeof a === 'string') expect(placeholders(b as string), path).toBe(placeholders(a));
      else if (a && typeof a === 'object') for (const [k, v] of Object.entries(a)) walk(v, (b as Record<string, unknown>)[k], `${path}.${k}`);
    };
    walk(en, fr, '');
  });
  it('are not left in English (only names and codes may match)', () => {
    const same: string[] = [];
    const walk = (a: unknown, b: unknown, path: string) => {
      if (typeof a === 'string') {
        if (a === b && a.length > 12) same.push(path);
      } else if (a && typeof a === 'object') for (const [k, v] of Object.entries(a)) walk(v, (b as Record<string, unknown>)[k], `${path}.${k}`);
    };
    walk(en, fr, '');
    expect(same).toEqual([]);
  });
});

describe('language choice', () => {
  it('reads ?lang=fr and defaults to English', () => {
    expect(detectLang('?lang=fr')).toBe('fr');
    localStorage.removeItem('lang');
    expect(detectLang('')).toBe('en');
  });
  it('remembers the last choice when the URL has none', () => {
    localStorage.setItem('lang', 'fr');
    expect(detectLang('')).toBe('fr');
    localStorage.removeItem('lang');
  });
  it('labels Durham Region in both languages', () => {
    expect(cityLabel('durham', 'en')).toBe('Durham Region');
    expect(cityLabel('durham', 'fr')).toBe('Région de Durham');
  });
});

describe('localizing /meta and area records', () => {
  const l03 = META.layers.find((l) => l.id === 'l03')!;
  const meta: Meta = {
    ...META,
    i18n: {
      fr: {
        layers: { l03: { name: 'Écoles', legend_label: 'Élèves à la norme', tooltip_label: 'Moyenne OQRE', value_unit: '% atteignant la norme', caveat: 'Mise en garde' } },
        overlays: {},
        chips: { schools: 'Écoles' },
        metrics: { population: { label: 'Population', unit: 'habitants' } },
        breakdowns: { age_bands: { label: 'Âge', unit: '% des habitants' } },
      },
    },
  };
  it('leaves English untouched', () => {
    expect(localizeMeta(meta, 'en')).toBe(meta);
  });
  it('swaps layer, chip and metric labels in French', () => {
    const m = localizeMeta(meta, 'fr');
    expect(m.layers.find((l) => l.id === 'l03')!.name).toBe('Écoles');
    expect(m.chips.find((c) => c.id === 'schools')!.name).toBe('Écoles');
    const rec = {
      metrics: { [l03.metric]: { label: 'EQAO average', unit: '% at or above standard' }, population: { label: 'Population', unit: 'residents' } },
      breakdowns: { age_bands: { label: 'Age', unit: '% of residents' } },
    } as unknown as AreaRecord;
    const out = localizeArea(rec, 'fr');
    expect(out.metrics[l03.metric]!.label).toBe('Moyenne OQRE');
    expect(out.metrics.population!.unit).toBe('habitants');
    expect(out.breakdowns.age_bands!.label).toBe('Âge');
  });
});
