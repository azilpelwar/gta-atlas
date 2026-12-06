import { describe, expect, it } from 'vitest';
import { classBreaks, classOf, matchScore, percentiles, quantile } from '../../pipeline/scoring.js';

describe('percentiles', () => {
  it('ranks ascending from 0 to 100', () => {
    const p = percentiles([{ id: 'a', value: 1 }, { id: 'b', value: 2 }, { id: 'c', value: 3 }]);
    expect([p.get('a'), p.get('b'), p.get('c')]).toEqual([0, 50, 100]);
  });
  it('gives ties their average rank', () => {
    const p = percentiles([{ id: 'a', value: 1 }, { id: 'b', value: 2 }, { id: 'c', value: 2 }, { id: 'd', value: 3 }]);
    expect(p.get('b')).toBe(50);
    expect(p.get('c')).toBe(50);
  });
  it('handles a single area and an empty set', () => {
    expect(percentiles([{ id: 'a', value: 7 }]).get('a')).toBe(50);
    expect(percentiles([]).size).toBe(0);
  });
});

describe('class breaks', () => {
  it('returns 6 ascending breaks for 5 quantile classes', () => {
    const b = classBreaks(Array.from({ length: 101 }, (_, i) => i))!;
    expect(b).toHaveLength(6);
    expect(b[0]).toBe(1);
    expect(b[5]).toBe(99);
    expect([...b].sort((x, y) => x - y)).toEqual(b);
  });
  it('winsorizes outliers at the 1st/99th percentile', () => {
    const vals = [...Array.from({ length: 999 }, (_, i) => i), 1_000_000];
    const b = classBreaks(vals)!;
    expect(b[5]).toBeLessThan(1000);
  });
  it('assigns classes 0–4 and clamps outside values', () => {
    const b = [0, 10, 20, 30, 40, 50];
    expect([classOf(-5, b), classOf(5, b), classOf(15, b), classOf(35, b), classOf(45, b), classOf(500, b)]).toEqual([0, 0, 1, 3, 4, 4]);
  });
  it('quantile matches percentile_cont', () => {
    expect(quantile([1, 2, 3, 4], 0.5)).toBe(2.5);
  });
});

describe('matchScore', () => {
  it('is the weighted mean over chips with data', () => {
    expect(matchScore([{ weight: 2, score: 80 }, { weight: 1, score: 50 }]).score).toBe(70);
  });
  it('returns null when fewer than half the chosen chips have data', () => {
    expect(matchScore([{ weight: 1, score: 80 }, { weight: 1, score: null }, { weight: 1, score: null }]).score).toBeNull();
  });
  it('ignores chips with weight 0', () => {
    expect(matchScore([{ weight: 0, score: 0 }, { weight: 1, score: 90 }]).score).toBe(90);
  });
});
