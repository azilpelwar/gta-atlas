// k6 load test for GTA Atlas (SPEC.md §12: layer switch < 300 ms once loaded; API p95 target 500 ms here).
// Run: make load — load/bench.sh starts an isolated stack (fixture data, high rate limits) and passes BASE_URL.
// Traffic mix: the map's real pattern is read-heavy: /meta once per visit, area records on click, compare,
// search while typing, nearby after an address pick; reports are rare writes.
import http from 'k6/http';
import { check, sleep } from 'k6';

const BASE = __ENV.BASE_URL || 'http://localhost:3000';
const VUS = Number(__ENV.VUS || 50);
const DURATION = `${Number(__ENV.DURATION_S || 30)}s`;
const JSON_HEADERS = { 'Content-Type': 'application/json' };

export const options = {
  scenarios: {
    mixed: {
      executor: 'ramping-vus',
      stages: [
        { duration: '10s', target: Math.ceil(VUS / 2) },
        { duration: DURATION, target: VUS },
        { duration: '5s', target: 0 },
      ],
      exec: 'mixed',
    },
    // Many VUs writing at the same moment: every 201 must become exactly one stored report (verify.sql).
    contention: { executor: 'shared-iterations', vus: 30, iterations: 300, startTime: '15s', exec: 'contention' },
  },
  thresholds: {
    http_req_failed: ['rate<0.01'],
    http_req_duration: ['p(95)<500'],
    'http_req_duration{name:meta}': ['p(95)<200'],
    'http_req_duration{name:area}': ['p(95)<300'],
    checks: ['rate>0.99'],
  },
};

export function setup() {
  const meta = http.get(`${BASE}/meta`, { tags: { name: 'meta' } });
  check(meta, { 'meta 200': (r) => r.status === 200 });
  const body = meta.json();
  const ids = body.areas_index.map((a) => a.id);
  const tor = body.areas_index.filter((a) => a.unit === 'tor_nbhd').map((a) => a.id);
  const names = body.areas_index.map((a) => a.name.split(/[\s-]/)[0].toLowerCase()).filter((n) => n.length >= 3);
  return { etag: meta.headers['Etag'] || meta.headers['ETag'], ids, tor, names };
}

const pick = (xs) => xs[Math.floor(Math.random() * xs.length)];

export function mixed(data) {
  const roll = Math.random();
  if (roll < 0.15) {
    const r = http.get(`${BASE}/meta`, { headers: data.etag ? { 'If-None-Match': data.etag } : {}, tags: { name: 'meta' } });
    check(r, { 'meta 200/304': (x) => x.status === 200 || x.status === 304 });
  } else if (roll < 0.6) {
    const r = http.get(`${BASE}/areas/${pick(data.ids)}`, { tags: { name: 'area' } });
    check(r, { 'area 200 + metrics': (x) => x.status === 200 && typeof x.json('metrics') === 'object' });
  } else if (roll < 0.72) {
    const a = pick(data.tor);
    let b = pick(data.tor);
    if (b === a) b = data.tor.find((x) => x !== a);
    const r = http.get(`${BASE}/areas?ids=${a},${b}`, { tags: { name: 'compare' } });
    check(r, { 'compare 200 + 2 areas': (x) => x.status === 200 && x.json('areas').length === 2 });
  } else if (roll < 0.9) {
    const r = http.get(`${BASE}/search?q=${encodeURIComponent(pick(data.names))}`, { tags: { name: 'search' } });
    check(r, { 'search 200': (x) => x.status === 200 && Array.isArray(x.json('results')) });
  } else if (roll < 0.99) {
    const lat = 43.64 + Math.random() * 0.1;
    const lng = -79.5 + Math.random() * 0.2;
    const r = http.get(`${BASE}/nearby?lat=${lat.toFixed(5)}&lng=${lng.toFixed(5)}`, { tags: { name: 'nearby' } });
    check(r, { 'nearby 200/422': (x) => x.status === 200 || x.status === 422 });
  } else {
    report(data);
  }
  sleep(0.1 + Math.random() * 0.3);
}

function report(data) {
  const r = http.post(`${BASE}/reports`, JSON.stringify({ area_id: pick(data.tor), comment: `load test ${__VU}-${__ITER}: value looks off` }), { headers: JSON_HEADERS, tags: { name: 'report' } });
  check(r, { 'report 201': (x) => x.status === 201 && x.json('status') === 'received' });
}

export function contention(data) {
  report(data);
}
