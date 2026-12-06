/**
 * Pre-rendered area pages and sitemap (SPEC.md FR-18, AC-13, docs/DECISIONS.md D-115). Each page carries the
 * area's facts as real HTML (search engines and screen readers), then loads the app from stable entry names,
 * which replaces the content with the map opened on that area.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { AreaRecord } from '../../src/modules/areas/record.js';
import { CITY_LABEL, MAIN_UNITS, areaKindLabel } from '../../src/lib/cities.js';

const esc = (s: unknown) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

function fmt(v: number | null, unit: string): string {
  if (v === null) return 'Not available';
  const n = Math.abs(v) >= 1000 ? Math.round(v).toLocaleString('en-CA') : String(Math.round(v * 10) / 10);
  if (unit.startsWith('$')) return `$${n}${unit.slice(1)}`;
  if (unit.startsWith('%')) return `${n}%${unit.slice(1)}`;
  return `${n} ${unit}`;
}

const CITY = CITY_LABEL as Record<string, string>;
const KEY_METRICS = ['population', 'eqao_avg', 'crime_rate', 'transit_dist_m', 'income_median', 'home_value_median', 'families_pct', 'owner_pct', 'shelter_30_pct', 'density', 'park_ha_per_1000', 'heat_delta_c', 'flood_share'];

export function areaPageHtml(a: AreaRecord, siteUrl: string, sourceNames: Record<string, string>): string {
  const city = CITY[a.city] ?? a.city;
  const title = `${a.name}, ${city}: schools, safety, transit and people | GTA Atlas`;
  const facts = KEY_METRICS.map((k) => [k, a.metrics[k]] as const).filter(([, m]) => m);
  const highlights = facts
    .filter(([, m]) => m!.value !== null)
    .slice(0, 3)
    .map(([, m]) => `${m!.label.toLowerCase()} ${fmt(m!.value, m!.unit)}`)
    .join(', ');
  const description = `Open data for ${a.name} in ${city}${highlights ? `: ${highlights}` : ''}. Every number shows its source and year.`;
  const url = `${siteUrl}/${a.city}/${a.slug}`;
  const rows = facts
    .map(([, m]) => `<tr><th scope="row">${esc(m!.label)}</th><td>${esc(m!.status === 'suppressed' ? 'Hidden by the source to protect privacy' : fmt(m!.value, m!.unit))}</td><td>${esc(m!.year)}</td><td>${esc(sourceNames[m!.source] ?? m!.source)}</td></tr>`)
    .join('\n');
  return `<!doctype html>
<html lang="en-CA">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}" />
<link rel="canonical" href="${esc(url)}" />
<meta property="og:type" content="website" />
<meta property="og:title" content="${esc(`${a.name}, ${city} | GTA Atlas`)}" />
<meta property="og:description" content="${esc(description)}" />
<meta property="og:url" content="${esc(url)}" />
<meta property="og:image" content="${esc(`${siteUrl}/og.png`)}" />
<meta name="twitter:card" content="summary_large_image" />
<script>(function(){var t=null;try{t=localStorage.getItem('theme')}catch(e){}if(t!=='light'&&t!=='dark'){t=window.matchMedia&&window.matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'}document.documentElement.setAttribute('data-theme',t)})();</script>
<link rel="stylesheet" href="/assets/app.css" />
<script type="module" src="/assets/app.js"></script>
</head>
<body>
<div id="root">
<main class="prerender">
<p><a href="/">GTA Atlas</a> · ${esc(city)}</p>
<h1>${esc(a.name)}</h1>
<p>${esc(description)}</p>
<table>
<caption>Key facts for ${esc(a.name)} (${esc(a.unit === 'tor_nbhd' ? 'City of Toronto neighbourhood' : areaKindLabel(a.unit, a.city))})</caption>
<thead><tr><th scope="col">Measure</th><th scope="col">Value</th><th scope="col">Year</th><th scope="col">Source</th></tr></thead>
<tbody>
${rows}
</tbody>
</table>
<p><a href="/?a=${esc(a.id)}">Open ${esc(a.name)} on the map</a> · <a href="/sources">Sources</a> · <a href="/methodology">Methodology</a></p>
<p><small>Information only, not real estate, legal or financial advice. Check with official sources before deciding.</small></p>
</main>
</div>
</body>
</html>
`;
}

export async function writeAreaPages(outDir: string, areas: AreaRecord[], siteUrl: string, sourceNames: Record<string, string>): Promise<number> {
  const urls: string[] = [`${siteUrl}/`, `${siteUrl}/sources`, `${siteUrl}/methodology`, `${siteUrl}/about`, `${siteUrl}/areas`];
  let n = 0;
  for (const a of [...areas].sort((x, y) => x.id.localeCompare(y.id))) {
    if (!(MAIN_UNITS as readonly string[]).includes(a.unit)) continue;
    const dir = path.join(outDir, 'pages', a.city, a.slug);
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, 'index.html'), areaPageHtml(a, siteUrl, sourceNames));
    urls.push(`${siteUrl}/${a.city}/${a.slug}`);
    n++;
  }
  const sitemap = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map((u) => `  <url><loc>${esc(u)}</loc></url>`).join('\n')}\n</urlset>\n`;
  await writeFile(path.join(outDir, 'sitemap.xml'), sitemap);
  await writeFile(path.join(outDir, 'robots.txt'), `User-agent: *\nAllow: /\nDisallow: /api/\nSitemap: ${siteUrl}/sitemap.xml\n`);
  return n;
}
