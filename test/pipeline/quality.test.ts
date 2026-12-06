/** Quality gates (D-161): raw census-code names and per-city coverage drops hold a build for review. */
import { describe, expect, it } from 'vitest';
import { findRegressions, isRawName } from '../../pipeline/quality.js';

describe('isRawName', () => {
  it('flags bare census codes', () => {
    for (const n of ['Census tract 5350527.10', 'tract 0577.12', '5350527.10', '0577.12', 'Area 12', 'Brampton · tract 5350577.12']) expect(isRawName(n)).toBe(true);
  });
  it('accepts human names, including the rare tract-number tie-breaker', () => {
    for (const n of ['Downtown Core (north-east)', "Fletcher's Meadow (inner west)", 'Springdale', 'Ajax', 'Rexdale-Kipling (central, tract 0250.01)', 'Ward 3 Lands']) expect(isRawName(n)).toBe(false);
  });
});

describe('findRegressions', () => {
  const row = (city: string, metric_id: string, with_value: number, areas = 100) => ({ city, metric_id, areas, with_value });
  it('reports a city that lost most of a metric it had', () => {
    const r = findRegressions([row('mississauga', 'childcare_count_1km', 95)], [row('mississauga', 'childcare_count_1km', 10)]);
    expect(r).toEqual([{ city: 'mississauga', metric: 'childcare_count_1km', before: 0.95, after: 0.1 }]);
  });
  it('counts a metric that vanished as a drop to 0', () => {
    expect(findRegressions([row('brampton', 'dev_apps_1km', 100)], [])).toHaveLength(1);
  });
  it('ignores small changes, gains, and metrics a city barely had', () => {
    expect(findRegressions(
      [row('toronto', 'a', 100), row('toronto', 'b', 40), row('durham', 'c', 20)],
      [row('toronto', 'a', 95), row('toronto', 'b', 0), row('durham', 'c', 90)],
    )).toEqual([]);
  });
});
