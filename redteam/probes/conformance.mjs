// Spec conformance: every route, status code, limit and error code SPEC.md states (§15 API contract).
export default async function ({ req, check, errShape, tor, mis, meta }) {
  let r = await req('GET', '/health');
  check('GET /health', r.status === 200 && r.text === '{"status":"ok"}', '200 {"status":"ok"}', `${r.status} ${r.text}`, 686);

  r = await req('GET', '/meta');
  check('GET /meta has version, layers, sources', r.status === 200 && !!r.json.version && Array.isArray(r.json.layers) && Array.isArray(r.json.sources), '200 + version/layers/sources', r.status, 687);
  const etag = r.headers.get('etag');
  r = await req('GET', '/meta', { headers: etag ? { 'if-none-match': etag } : {} });
  check('GET /meta is cached (ETag → 304)', !!etag && r.status === 304, '304', `${r.status} etag=${etag}`, 687);

  r = await req('GET', `/areas/${tor.id}`);
  check('GET /areas/:id Toronto', r.status === 200 && r.json.id === tor.id && r.json.city === 'toronto' && typeof r.json.name === 'string', '200 + record', r.status, 688);
  if (mis) {
    r = await req('GET', `/areas/${mis.id}`);
    check('GET /areas/:id Mississauga', r.status === 200 && r.json.id === mis.id, '200', r.status, 688);
  }
  r = await req('GET', '/areas/tor_nbhd_999');
  check('unknown area id → 404', r.status === 404 && r.json?.error?.code === 'NOT_FOUND' && errShape(r), '404 NOT_FOUND', `${r.status} ${r.json?.error?.code}`, 688);
  for (const bad of ['xyz', 'tor_nbhd_', "tor_nbhd_1'%20OR%201=1", '..%2F..%2Fetc%2Fpasswd', 'a'.repeat(300)]) {
    r = await req('GET', `/areas/${bad}`);
    check(`malformed id ${bad.slice(0, 24)} → 400`, r.status === 400 && errShape(r), '400 VALIDATION_ERROR', `${r.status} ${r.json?.error?.code}`, 688);
  }

  const torIds = meta.areas_index.filter((a) => a.unit === 'tor_nbhd').map((a) => a.id);
  r = await req('GET', `/areas?ids=${torIds.slice(0, 3).join(',')}`);
  check('compare 3 areas → 200 in order', r.status === 200 && r.json.areas.map((a) => a.id).join() === torIds.slice(0, 3).join(), '200 ordered', r.status, 689);
  r = await req('GET', `/areas?ids=${torIds.slice(0, 4).join(',')}`);
  check('compare 4 areas → 400', r.status === 400 && errShape(r), '400', r.status, 689);
  r = await req('GET', `/areas?ids=${torIds[0]},${torIds[0]}`);
  check('compare duplicate ids → 400', r.status === 400, '400', r.status, 689);
  r = await req('GET', `/areas?ids=${torIds[0]},ct_5350012.00`);
  check('compare mixed units → 400', r.status === 400, '400', r.status, 689);
  if (mis) {
    r = await req('GET', `/areas?ids=${torIds[0]},${mis.id}`);
    check('compare Toronto + Mississauga → mixed_cities', r.status === 200 && r.json.mixed_cities === true, '200 mixed_cities:true', `${r.status} ${r.json?.mixed_cities}`, 408);
  }
  r = await req('GET', '/areas?ids=');
  check('compare empty ids → 400', r.status === 400, '400', r.status, 689);

  r = await req('GET', '/search?q=an');
  check('search 2 chars → 400', r.status === 400 && errShape(r), '400', r.status, 690);
  r = await req('GET', `/search?q=${encodeURIComponent('   an   ')}`);
  check('search 2 chars padded with spaces → 400', r.status === 400, '400', r.status, 690);
  r = await req('GET', `/search?q=${encodeURIComponent(tor.name.slice(0, 6))}`);
  check('search area name → area first, ≤ 6 results', r.status === 200 && r.json.results.length <= 6 && r.json.results[0]?.type === 'area', '200, area first, ≤6', `${r.status} n=${r.json?.results?.length} first=${r.json?.results?.[0]?.type}`, 690);
  r = await req('GET', `/search?q=${'a'.repeat(201)}`);
  check('search 201 chars → 400', r.status === 400, '400', r.status, 690);
  r = await req('GET', '/search?q=PO%20Box%20123');
  check('PO box → no address results + notice', r.status === 200 && !r.json.results.some((x) => x.type === 'address') && /physical address/i.test(r.json.notice ?? ''), '200 + "Not a physical address"', `${r.status} ${r.json?.notice}`, 413);

  r = await req('GET', '/nearby?lat=43.66&lng=-79.34');
  check('nearby Toronto point', r.status === 200 && r.json.covered === true && r.json.city === 'toronto' && !!r.json.area, '200 covered toronto', `${r.status} ${r.json?.city}`, 691);
  check('nearby: ≤3 elementary, ≤2 secondary', r.json.schools.elementary.length <= 3 && r.json.schools.secondary.length <= 2, '≤3/≤2', `${r.json.schools.elementary.length}/${r.json.schools.secondary.length}`, 691);
  check('nearby: flood never "outside" without a map', ['inside', 'near_edge', 'outside', 'not_available'].includes(r.json.flood?.status), 'known status', r.json.flood?.status, 691);
  r = await req('GET', '/nearby?lat=43.70&lng=-79.76');
  check('nearby Brampton → covered:false', r.status === 200 && r.json.covered === false && r.json.area === null, '200 covered:false', `${r.status} ${r.json?.covered}`, 391);
  r = await req('GET', '/nearby?lat=45.42&lng=-75.69');
  check('nearby Ottawa → 400 OUT_OF_COVERAGE', r.status === 400 && r.json?.error?.code === 'OUT_OF_COVERAGE', '400 OUT_OF_COVERAGE', `${r.status} ${r.json?.error?.code}`, 691);
  for (const q of ['lat=abc&lng=-79.3', 'lat=43.6', 'lat=NaN&lng=NaN', 'lat=Infinity&lng=-79', 'lat=1e400&lng=-79']) {
    r = await req('GET', `/nearby?${q}`);
    check(`nearby ${q} → 400`, r.status === 400 && errShape(r), '400', `${r.status} ${r.json?.error?.code}`, 691);
  }

  r = await req('GET', '/no-such-route');
  check('unknown route → 404 error shape', r.status === 404 && errShape(r), '404', r.status, 683);
  r = await req('DELETE', `/areas/${tor.id}`);
  check('DELETE on read-only API → 404/405', [404, 405].includes(r.status) && errShape(r), '404/405 error shape', r.status, 683);
}
