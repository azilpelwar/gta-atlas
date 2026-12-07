import { describe, expect, it } from 'vitest';
import { osmDetails } from '../../pipeline/sources/overpass.js';

describe('osmDetails (D-183)', () => {
  it('keeps address, hours, website, operator and wheelchair access', () => {
    expect(osmDetails({ 'addr:housenumber': '12', 'addr:street': 'Main St', opening_hours: 'Mo-Su 08:00-22:00', website: 'https://shop.example/', operator: 'Loblaw', wheelchair: 'yes', phone: '+1 416 555 0100', email: 'a@b.c' }))
      .toEqual({ address: '12 Main St', opening_hours: 'Mo-Su 08:00-22:00', website: 'https://shop.example/', operator: 'Loblaw', wheelchair: 'yes' });
  });

  it('keeps cuisine as readable text', () => {
    expect(osmDetails({ cuisine: 'coffee_shop;italian' }).cuisine).toBe('coffee shop, italian');
  });

  it('drops unsafe or unknown values', () => {
    expect(osmDetails({ website: 'javascript:alert(1)', wheelchair: 'maybe', opening_hours: '  ' })).toEqual({});
    expect(osmDetails({ 'contact:website': 'http://x.example/a' }).website).toBe('http://x.example/a');
    expect(osmDetails({ opening_hours: 'x'.repeat(500) }).opening_hours).toHaveLength(200);
  });
});
