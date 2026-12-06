// Area pages escape names as HTML (pipeline/build/pages.ts).
const html = (s) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
// Web container: CSP, security headers, area pages, unknown slugs, API proxy (SPEC.md:503, 693).
export default async function ({ req, check, skip, WEB, tor, others = [] }) {
  const up = await fetch(WEB + '/').catch(() => null);
  if (!up) return skip('web probes', `web not reachable at ${WEB}`);
  let r = await req('GET', '/', { base: WEB });
  const csp = r.headers.get('content-security-policy') ?? '';
  check('strict CSP on the app', /default-src 'self'/.test(csp) && !/unsafe-inline/.test(csp.match(/script-src[^;]*/)?.[0] ?? '') && /frame-ancestors 'none'/.test(csp), "default-src 'self', no unsafe-inline scripts", csp.slice(0, 80), 503);
  check('nosniff + referrer policy', r.headers.get('x-content-type-options') === 'nosniff' && !!r.headers.get('referrer-policy'), 'set', `${r.headers.get('x-content-type-options')} ${r.headers.get('referrer-policy')}`, 503);
  check('no cookies on the site', !r.headers.get('set-cookie'), 'none', r.headers.get('set-cookie'), 502);
  r = await req('GET', `/toronto/${tor.slug}`, { base: WEB });
  check('pre-rendered area page', r.status === 200 && r.text.includes(tor.name.replace(/&/g, '&amp;')), '200 with area name', r.status, 693);
  r = await req('GET', '/toronto/no-such-place', { base: WEB });
  check('unknown slug → 404', r.status === 404, '404', r.status, 693);
  for (const a of others) {
    r = await req('GET', `/${a.city}/${a.slug}`, { base: WEB });
    check(`pre-rendered ${a.city} area page`, r.status === 200 && r.text.includes(html(a.name)) && /<meta name="description"/.test(r.text), '200 with area name and description', r.status, 693);
    r = await req('GET', `/${a.city}/no-such-place`, { base: WEB });
    check(`unknown ${a.city} slug → 404`, r.status === 404, '404', r.status, 693);
  }
  r = await req('GET', '/toronto/..%2F..%2Fetc%2Fpasswd', { base: WEB });
  check('path traversal on area pages', [400, 404].includes(r.status) && !r.text.includes('root:'), '400/404', r.status, 503);
  r = await req('GET', '/api/health', { base: WEB });
  check('/api proxied to the API', r.status === 200 && r.text === '{"status":"ok"}', '200', r.status, 693);
  r = await req('GET', '/sitemap.xml', { base: WEB });
  check('sitemap.xml', r.status === 200 && r.text.includes('<urlset'), '200 urlset', r.status, 693);
}
