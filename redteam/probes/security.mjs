// Security: injection, malformed input, body limits, mass assignment, leakage (SPEC.md §15 hardening, line 791).
export default async function ({ req, check, errShape, tor, secrets }) {
  const ok = { area_id: tor.id, comment: 'Red team: the value looks off', metric: 'crime_rate' };

  let r = await req('POST', '/reports', { body: { ...ok, id: '00000000-0000-0000-0000-000000000000', status: 'resolved', created_at: '2000-01-01T00:00:00Z' } });
  check('mass assignment of id/status/created_at ignored', r.status === 201 && r.json.id !== '00000000-0000-0000-0000-000000000000' && r.json.status === 'received' && !r.json.created_at.startsWith('2000'), '201 server-owned fields', `${r.status} ${JSON.stringify(r.json)}`, 693);

  const email = `redteam-${Date.now()}@example.com`;
  secrets.push(email);
  r = await req('POST', '/reports', { body: { ...ok, email } });
  check('report email is not echoed', r.status === 201 && !r.text.includes(email), '201 without email', `${r.status}`, 791);

  r = await req('POST', '/reports', { body: { ...ok, website: 'http://spam.example' } });
  check('honeypot filled → 400 REJECTED', r.status === 400 && r.json?.error?.code === 'REJECTED', '400 REJECTED', `${r.status} ${r.json?.error?.code}`, 425);

  r = await req('POST', '/reports', { body: { ...ok, comment: 'x'.repeat(1001) } });
  check('comment 1,001 chars → 400', r.status === 400 && errShape(r), '400', r.status, 693);
  r = await req('POST', '/reports', { body: { ...ok, comment: 'x'.repeat(1000) } });
  check('comment 1,000 chars → 201', r.status === 201, '201', r.status, 693);
  r = await req('POST', '/reports', { body: { ...ok, comment: '    ' } });
  check('whitespace-only comment → 400', r.status === 400, '400', r.status, 693);
  r = await req('POST', '/reports', { body: { ...ok, email: 'not-an-email' } });
  check('bad email → 400', r.status === 400, '400', r.status, 693);
  r = await req('POST', '/reports', { body: { ...ok, area_id: 'tor_nbhd_999' } });
  check('report on unknown area → 404', r.status === 404, '404', r.status, 693);
  r = await req('POST', '/reports', { body: { ...ok, metric: "x'; DROP TABLE reports;--" } });
  check('SQL in metric → 400', r.status === 400, '400', r.status, 693);
  r = await req('POST', '/reports', { body: { ...ok, comment: "'); DROP TABLE reports; -- <script>alert(1)</script>" } });
  check('SQL/HTML in comment stored as text', r.status === 201, '201 (stored as text)', r.status, 693);
  r = await req('POST', '/reports', { body: { ...ok, comment: 'nul\u0000byte' } });
  check('NUL in comment → 400, not 500', r.status === 400 && errShape(r), '400', r.status, 693);
  r = await req('POST', '/reports', { raw: '{"area_id":', headers: { 'content-type': 'application/json' } });
  check('malformed JSON → 400 error shape', r.status === 400 && errShape(r), '400', `${r.status} ${r.json?.error?.code}`, 683);
  r = await req('POST', '/reports', { raw: 'area_id=x', headers: { 'content-type': 'text/plain' } });
  check('wrong content type → 415/400', [400, 415].includes(r.status) && errShape(r), '400/415', r.status, 683);
  r = await req('POST', '/reports', { raw: JSON.stringify({ ...ok, comment: 'x'.repeat(200_000) }), headers: { 'content-type': 'application/json' } });
  check('body over 100 kB → 413', r.status === 413 && errShape(r), '413', r.status, 791);
  r = await req('POST', '/reports', { raw: '[]', headers: { 'content-type': 'application/json' } });
  check('array body → 400', r.status === 400, '400', r.status, 683);
  r = await req('POST', '/reports', { raw: '{"__proto__":{"admin":true},"area_id":"' + tor.id + '","comment":"proto"}', headers: { 'content-type': 'application/json' } });
  check('__proto__ in body does not crash', [201, 400].includes(r.status), '201/400', r.status, 683);

  for (const q of ["' OR 1=1 --", '%27%3B%20SELECT%20pg_sleep(5)--', '<script>alert(1)</script>', '\u0000\u0000abc', '((((((((((']) {
    const t = Date.now();
    r = await req('GET', `/search?q=${encodeURIComponent(q)}`);
    check(`search injection ${JSON.stringify(q).slice(0, 20)}`, [200, 400].includes(r.status) && Date.now() - t < 3000 && (r.status === 200 || errShape(r)), '200/400 fast', `${r.status} ${Date.now() - t}ms`, 690);
  }

  r = await req('GET', '/areas/tor_nbhd_999');
  check('404 leaks no stack or SQL', !/at\s+\w+\s*\(|SELECT|stack|node_modules/i.test(r.text), 'no internals', r.text.slice(0, 60), 791);
  r = await req('GET', `/areas/${tor.id}`);
  check('helmet headers on API', r.headers.get('x-content-type-options') === 'nosniff' && !!r.headers.get('content-security-policy'), 'nosniff + CSP', `${r.headers.get('x-content-type-options')} csp=${!!r.headers.get('content-security-policy')}`, 503);
  check('no x-powered-by', !r.headers.get('x-powered-by'), 'absent', r.headers.get('x-powered-by'), 503);
  check('no cookies set', !r.headers.get('set-cookie'), 'no set-cookie', r.headers.get('set-cookie'), 502);
  r = await req('GET', `/areas/${tor.id}`, { headers: { origin: 'https://evil.example' } });
  check('CORS off (no allow-origin for other sites)', !r.headers.get('access-control-allow-origin'), 'absent', r.headers.get('access-control-allow-origin'), 791);
}
