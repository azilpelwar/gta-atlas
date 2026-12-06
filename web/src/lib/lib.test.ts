import { describe, expect, it } from 'vitest';
import { META } from '@/test/render';
import { districtUntil, interactionLayers, levelAtZoom, unitViews } from '@/lib/map-style';
import { dockGroups } from '@/components/map/LayerDock';

import { estimateCosts, marginalTax } from './costs';
import { fmtDistance, fmtMoney, fmtValue, fmtValueParts } from './format';
import { computeMatch } from './match';
import { parseState, serializeState, EMPTY_STATE } from './url-state';

const known = {
  layers: new Set(META.layers.filter((l) => l.kind === 'dock').map((l) => l.id)),
  overlays: new Set(META.overlays.map((o) => o.id)),
  chips: new Set(META.chips.map((c) => c.id)),
};

describe('cost calculator', () => {
  it('computes Ontario and Toronto land transfer tax at $1,000,000', () => {
    expect(marginalTax(1_000_000, META.rates.ontario_ltt.brackets)).toBe(16_475);
    const r = estimateCosts(META.rates, 'toronto', 1_000_000, false);
    expect(r.ontarioLtt).toBe(16_475);
    expect(r.torontoMltt).toBe(16_475);
    expect(r.totalLtt).toBe(32_950);
  });
  it('applies first-time buyer rebates, capped at the tax', () => {
    const r = estimateCosts(META.rates, 'toronto', 1_000_000, true);
    expect(r.ontarioRebate).toBe(4_000);
    expect(r.torontoRebate).toBe(4_475);
    expect(estimateCosts(META.rates, 'toronto', 100_000, true).ontarioRebate).toBe(marginalTax(100_000, META.rates.ontario_ltt.brackets));
  });
  it('has no municipal tax in Mississauga and uses the assessed value for property tax', () => {
    const r = estimateCosts(META.rates, 'mississauga', 800_000, false, 600_000);
    expect(r.torontoMltt).toBeNull();
    expect(r.propertyTax).toBe(Math.round(600_000 * META.rates.property_tax.mississauga!.residential_rate));
  });
});

describe('My match (JS twin of the map expression)', () => {
  it('orients lower-is-better inputs and weights chips', () => {
    const pct: Record<string, number> = { l03: 80, l01: 20, l02: 40 };
    const r = computeMatch(META, { schools: 1, safety: 1 }, (id) => pct[id] ?? null);
    // schools = 80; safety = (2·(100−20) + 1·(100−40)) / 3 = 73.33; mean = 76.67 → 77
    expect(r.score).toBe(77);
    expect(r.used).toBe(2);
  });
  it('returns null when fewer than half the priorities have data', () => {
    const r = computeMatch(META, { schools: 1, safety: 1, transit: 1 }, (id) => (id === 'l03' ? 50 : null));
    expect(r.score).toBeNull();
  });
});

describe('URL state', () => {
  it('round-trips a full state', () => {
    const s = { ...EMPTY_STATE, center: [-79.4, 43.7] as [number, number], zoom: 12, layer: 'l03', overlays: [META.overlays[0]!.id], priorities: { schools: 2 }, area: 'tor_nbhd_070', compare: ['tor_nbhd_070', 'tor_nbhd_073'], pin: null };
    const qs = serializeState(s);
    const back = parseState(new URLSearchParams(qs), known);
    expect(back.dropped).toEqual([]);
    expect(back.state.layer).toBe('l03');
    expect(back.state.compare).toEqual(['tor_nbhd_070', 'tor_nbhd_073']);
    expect(back.state.priorities).toEqual({ schools: 2 });
  });
  it('drops unknown and invalid params and reports them', () => {
    const { state, dropped } = parseState(new URLSearchParams('v=1&layer=nope&a=DROP TABLE&cmp=tor_nbhd_001,tor_nbhd_001&p=schools:9&utm=x'), known);
    expect(state.layer).toBeNull();
    expect(state.area).toBeNull();
    expect(state.compare).toEqual(['tor_nbhd_001']);
    expect(state.priorities).toEqual({});
    expect(new Set(dropped)).toEqual(new Set(['utm', 'layer', 'a', 'cmp', 'p']));
  });
});

describe('formatting', () => {
  it('formats money and distances', () => {
    expect(fmtMoney(16475)).toMatch(/\$16,475/);
    expect(fmtDistance(860)).toBe('860 m');
    expect(fmtDistance(3000)).toBe('3 km');
  });
});

describe('fmtBetterThan', () => {
  it('reads "best in city" for the top area instead of "better than 100%"', async () => {
    const { fmtBetterThan } = await import('./format');
    expect(fmtBetterThan(99.7)).toBe('best in city');
    expect(fmtBetterThan(61.6)).toBe('better than 62%');
    expect(fmtBetterThan(0)).toBe('better than 0%');
  });
});

describe('Phase 2 cities and language in the URL', () => {
  it('accepts Brampton and Durham area ids and a Durham pin', () => {
    const { state, dropped } = parseState(new URLSearchParams('v=1&a=ct_area_5350576.93&cmp=ct_area_5320009.01&pin=43.900,-78.850&lang=fr'), known);
    expect(dropped).toEqual([]);
    expect(state.area).toBe('ct_area_5350576.93');
    expect(state.compare).toEqual(['ct_area_5320009.01']);
    expect(state.pin).toEqual({ lat: 43.9, lng: -78.85 });
  });
  it('has no property tax rate for Durham Region (varies by municipality)', () => {
    const r = estimateCosts({ ...META.rates, property_tax: { ...META.rates.property_tax, durham: undefined } }, 'durham', 800_000, false);
    expect(r.propertyTax).toBeNull();
    expect(r.torontoMltt).toBeNull();
  });
});

describe('fmtValueParts (panel figure + unit)', () => {
  const cases: [number, string, number?][] = [
    [11.6, 'per 1,000 residents, 3-yr avg'], [45.2, '% of households'], [2100, '$ per month'], [850000, '$ median value'],
    [860, 'm'], [1450, 'm to nearest station'], [1.2, '°C vs city average'], [-0.4, '°C'], [175, 'incidents, 3 years'], [3, ''],
  ];
  it.each(cases)('%s %s joins back to fmtValue', (v, unit, p) => {
    const parts = fmtValueParts(v, unit, p);
    expect(parts.unit ? `${parts.num} ${parts.unit}` : parts.num).toBe(fmtValue(v, unit, p));
    expect(parts.num).toMatch(/\d/);
  });
  it('keeps the unit words out of the figure', () => {
    expect(fmtValueParts(11.6, 'per 1,000 residents')).toEqual({ num: '11.6', unit: 'per 1,000 residents' });
    expect(fmtValueParts(45, '% of households')).toEqual({ num: '45%', unit: 'of households' });
    expect(fmtValueParts(null, 'm')).toEqual({ num: '—', unit: '' });
  });
});


describe('zoom levels (D-176)', () => {
  const meta = { ...META, zoom: { ct_from: 11, hex_from: 13, data_min: 8, district_until: 10 } };
  const schools = { ...meta.layers.find((l) => l.id === 'l03')!, district_classes: [60, 65, 68, 70, 72, 78] };
  const rents = { ...meta.layers.find((l) => l.id === 'l14')!, district_classes: null };

  it('draws districts below district_until, then main areas, then tracts', () => {
    const v = unitViews(meta, schools);
    expect(v.find((x) => x.unit === 'district')).toMatchObject({ minzoom: 7, maxzoom: 10 });
    expect(v.find((x) => x.unit === 'tor_nbhd')).toMatchObject({ minzoom: 10, maxzoom: 11 });
    expect(v.find((x) => x.unit === 'ct')).toMatchObject({ minzoom: 11 });
    expect(levelAtZoom(meta, schools, 9)).toBe('district');
    expect(levelAtZoom(meta, schools, 10.5)).toBe('area');
    expect(levelAtZoom(meta, schools, 12)).toBe('tract');
  });

  it('keeps layers without district values (CMHC zones) at their own unit', () => {
    expect(districtUntil(meta, rents)).toBeNull();
    expect(unitViews(meta, rents).some((x) => x.unit === 'district')).toBe(false);
  });

  it('makes districts clickable only while they are drawn', () => {
    const ids = interactionLayers(meta, 'light', schools).map((l) => [l.id, (l as { minzoom?: number }).minzoom, (l as { maxzoom?: number }).maxzoom]);
    expect(ids).toContainEqual(['hit-district', 7, 10]);
    expect(ids).toContainEqual(['hit-tor_nbhd', 10, 11]);
    const without = interactionLayers(meta, 'light', rents).map((l) => l.id);
    expect(without).not.toContain('hit-district');
  });

  it('works with versions built before districts existed', () => {
    const old = { ...meta, zoom: { ct_from: 11, hex_from: 13 } };
    expect(unitViews(old, schools).some((x) => x.unit === 'district')).toBe(false);
  });
});

describe('dock topics (D-177)', () => {
  it('groups dock layers under the panel section names, My match first when priorities are set', () => {
    const g = dockGroups(META, true);
    expect(g[0]!.id).toBe('match');
    expect(g.find((x) => x.id === 'safety')!.items.map((i) => i.id)).toEqual(['l01', 'l02']);
    const all = g.flatMap((x) => x.items.map((i) => i.id));
    expect(new Set(all).size).toBe(all.length);
    expect(dockGroups(META, false).some((x) => x.id === 'match')).toBe(false);
  });
});
