// Rate limits (SPEC.md:425, 590, 690): reports 5 per 10 min per IP, search stricter than the global limit.
// Run last among HTTP probes: it uses up this IP's report quota.
// RT_REPORT_LIMIT is the REPORT_RATE_LIMIT_MAX the app runs with (default 5, the spec's value). Run this area on a
// freshly restarted app at the default so earlier probes have not used the quota (see run.sh).
export default async function ({ req, check, tor }) {
  const limit = Number(process.env.RT_REPORT_LIMIT ?? 5);
  let got429 = null;
  let accepted = 0;
  for (let i = 0; i < limit + 3; i++) {
    const r = await req('POST', '/reports', { body: { area_id: tor.id, comment: `rate ${i}` } });
    if (r.status === 429) {
      got429 = r;
      break;
    }
    if (r.status === 201) accepted++;
  }
  check(`reports: ${limit} accepted, then 429 RATE_LIMITED + retry-after`, accepted === limit && !!got429 && got429.json?.error?.code === 'RATE_LIMITED' && !!got429.headers.get('retry-after'), `${limit} x 201 then 429`, `${accepted} x 201 then ${got429 ? got429.status : 'no 429'}`, 425);
  // Forged X-Forwarded-For through the web proxy must not reset the quota (D-131).
  const viaWeb = await fetch(`${process.env.WEB_URL ?? 'http://localhost:8080'}/`).then(() => true, () => false);
  if (viaWeb) {
    const codes = [];
    for (let i = 0; i < limit + 2; i++) {
      const r = await req('POST', '/api/reports', { base: process.env.WEB_URL ?? 'http://localhost:8080', body: { area_id: tor.id, comment: `xff ${i}` }, headers: { 'x-forwarded-for': `198.51.100.${i}` } });
      codes.push(r.status);
    }
    check('forged X-Forwarded-For via web does not dodge the report limit', codes.includes(429) && codes.filter((c) => c === 201).length <= limit, `≤ ${limit} x 201, then 429`, codes.join(','), 425);
  }
  const results = await Promise.all(Array.from({ length: 80 }, () => req('GET', `/search?q=${encodeURIComponent(tor.name.slice(0, 5))}`)));
  const n429 = results.filter((r) => r.status === 429).length;
  check('search rate limited per IP', n429 > 0 && results.every((r) => [200, 429].includes(r.status)), 'some 429 out of 80, rest 200', `${n429} x 429`, 690);
}
