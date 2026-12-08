import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

// The map page's HTML as nginx serves it, before any JavaScript runs (link previews and crawlers see only this).
const root = path.resolve(import.meta.dirname, '..', '..');
const html = readFileSync(path.join(root, 'index.html'), 'utf8');
const doc = new DOMParser().parseFromString(html, 'text/html');
const meta = (attr: 'name' | 'property', key: string) => doc.head.querySelector(`meta[${attr}="${key}"]`)?.getAttribute('content');

describe('map page HTML (no JavaScript)', () => {
  it('has a title, description and canonical URL', () => {
    expect(doc.title).toBe('GTA Atlas: compare GTA neighbourhoods');
    expect(meta('name', 'description')).toMatch(/Toronto, Mississauga, Brampton and Durham Region/);
    expect(doc.head.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe('https://atlas.zilpelwar.com/');
  });

  it('has Open Graph and Twitter card tags with an absolute 1200x630 preview image that exists', () => {
    expect(meta('property', 'og:title')).toBe(doc.title);
    expect(meta('property', 'og:description')).toBe(meta('name', 'description'));
    expect(meta('property', 'og:type')).toBe('website');
    expect(meta('property', 'og:url')).toBe('https://atlas.zilpelwar.com/');
    expect(meta('property', 'og:image')).toBe('https://atlas.zilpelwar.com/og.png');
    expect(meta('property', 'og:image:width')).toBe('1200');
    expect(meta('property', 'og:image:height')).toBe('630');
    expect(meta('property', 'og:image:alt')).toBeTruthy();
    expect(meta('name', 'twitter:card')).toBe('summary_large_image');
    const png = readFileSync(path.join(root, 'public', 'og.png'));
    expect(png.subarray(1, 4).toString()).toBe('PNG');
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1200, 630]);
    expect(statSync(path.join(root, 'public', 'og.png')).size).toBeLessThan(300_000);
  });

  it('keeps exactly one inline script (the CSP hash in web/Dockerfile covers one) and has no-JS content', () => {
    expect(html.match(/<script>/g)).toHaveLength(1);
    expect(html).toMatch(/<noscript>[\s\S]*<h1>GTA Atlas: compare GTA neighbourhoods<\/h1>/);
  });
});
