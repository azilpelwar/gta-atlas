import type { StyleSpecification } from 'maplibre-gl';
import { describe, expect, it } from 'vitest';
import { POINT_LABEL_MINZOOM, pointLabel, pointLabelLayer } from './point-labels';

const withGlyphs = (font?: string[]): StyleSpecification => ({
  version: 8,
  glyphs: 'https://example.test/fonts/{fontstack}/{range}.pbf',
  sources: {},
  layers: [
    { id: 'bg', type: 'background' },
    ...(font ? [{ id: 'place', type: 'symbol', source: 'x', layout: { 'text-font': font } } as never] : []),
  ],
});

describe('pointLabel (D-182)', () => {
  it('names the point and says what it is', () => {
    expect(pointLabel({ name: 'Riverdale Montessori', type: 'private_school' })).toBe('Riverdale Montessori · Private school');
    expect(pointLabel({ name: 'Annex Child Care Centre', type: 'child_care' })).toBe('Annex Child Care Centre · Child care centre');
    expect(pointLabel({ name: 'Annex Junior PS', type: 'school' })).toBe('Annex Junior PS · Publicly funded school');
    expect(pointLabel({ name: 'Annex Junior PS', type: 'school', sub: 'elementary', eqao: 71.6 })).toBe('Annex Junior PS · Publicly funded school · Elementary · EQAO 72%');
    expect(pointLabel({ name: 'Bloor', type: 'station', sub: 'subway' })).toBe('Bloor · Subway station');
    expect(pointLabel({ name: 'Annex Market 1', type: 'grocery' })).toBe('Annex Market 1 · Grocery store');
    expect(pointLabel({ name: 'High Park', type: 'park', ha: 161.2 })).toBe('High Park · Park · 161 ha');
    expect(pointLabel({ name: 'Annex Café 1', type: 'cafe', sub: 'restaurant' })).toBe('Annex Café 1 · Restaurant');
    expect(pointLabel({ name: 'Annex Walk-in Clinic', type: 'clinic' })).toBe('Annex Walk-in Clinic · Clinic');
  });

  it('falls back to the kind alone, and to nothing for an unnamed unknown point', () => {
    expect(pointLabel({ name: '', type: 'child_care' })).toBe('Child care centre');
    expect(pointLabel({ type: 'mystery' })).toBeNull();
    expect(pointLabel({ name: '24 123456 BLD', type: 'permit' })).toBe('Building permit');
  });
});

describe('pointLabelLayer (D-182)', () => {
  it("writes names from the label zoom with the basemap's own font", () => {
    const l = pointLabelLayer(withGlyphs(['Noto Sans Italic']), ['school', 'private_school'], 'light');
    expect(l).toMatchObject({ id: 'pts-label', type: 'symbol', minzoom: POINT_LABEL_MINZOOM, filter: ['in', ['get', 'type'], ['literal', ['school', 'private_school']]] });
    expect((l as { layout: Record<string, unknown> }).layout['text-font']).toEqual(['Noto Sans Italic']);
    expect((l as { layout: Record<string, unknown> }).layout['text-field']).toEqual(['get', 'name']);
  });

  it('is skipped without glyphs, and never labels permits', () => {
    expect(pointLabelLayer({ ...withGlyphs(), glyphs: undefined }, ['child_care'], 'dark')).toBeNull();
    expect(pointLabelLayer(withGlyphs(), ['permit'], 'dark')).toBeNull();
    expect(pointLabelLayer(withGlyphs(), ['child_care'], 'dark')).toMatchObject({ layout: { 'text-font': ['Noto Sans Regular'] } });
  });
});
