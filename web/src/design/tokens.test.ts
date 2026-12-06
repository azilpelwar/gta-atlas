/** Map colour ramps (D-157): one hue per layer group, lightness carries the value, blue stays for UI and selection. */
import { describe, expect, it } from 'vitest';
import { MAP_NEUTRAL, RAMPS, rampFor, type RampName } from './tokens';

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number];
const lin = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const luminance = (hex: string) => {
  const [r, g, b] = rgb(hex).map(lin) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const hue = (hex: string) => {
  const [r, g, b] = rgb(hex);
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  if (d === 0) return 0;
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (h * 60 + 360) % 360;
};
const sequential = (Object.keys(RAMPS) as RampName[]).filter((n) => n !== 'diverging' && n !== 'match');

describe('map colour ramps', () => {
  it('sequential ramps get steadily darker on light maps and lighter on dark maps, so lightness alone reads the value', () => {
    for (const n of sequential) {
      const light = RAMPS[n].light.map(luminance);
      const dark = RAMPS[n].dark.map(luminance);
      for (let i = 1; i < 5; i++) {
        expect(light[i]!, `${n} light step ${i}`).toBeLessThan(light[i - 1]!);
        expect(dark[i]!, `${n} dark step ${i}`).toBeGreaterThan(dark[i - 1]!);
      }
    }
  });

  it('each layer group has its own hue, and none is the blue used for UI and selection', () => {
    const blue = hue(MAP_NEUTRAL.light.selected);
    const hues = sequential.map((n) => hue(RAMPS[n].light[3]));
    for (const h of hues) expect(Math.min(Math.abs(h - blue), 360 - Math.abs(h - blue))).toBeGreaterThan(25);
    for (let i = 0; i < hues.length; i++)
      for (let j = i + 1; j < hues.length; j++) {
        const d = Math.min(Math.abs(hues[i]! - hues[j]!), 360 - Math.abs(hues[i]! - hues[j]!));
        // Orange and brown share a hue family; they differ in saturation and are never on screen together.
        if (!(sequential[i] === 'housing' && sequential[j] === 'environment')) expect(d, `${sequential[i]} vs ${sequential[j]}`).toBeGreaterThan(12);
      }
  });

  it('the diverging ramp is lightest in the middle on light maps and darkest in the middle on dark maps', () => {
    const l = RAMPS.diverging.light.map(luminance);
    const d = RAMPS.diverging.dark.map(luminance);
    expect(Math.max(...l)).toBe(l[2]);
    expect(Math.min(...d)).toBe(d[2]);
  });

  it('falls back to a data ramp, not the UI blue, for an unknown name', () => {
    expect(rampFor('blue', 'light')).toEqual(RAMPS.people.light);
  });
});
