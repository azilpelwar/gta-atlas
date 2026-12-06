// Red team runner: imports one module per area from ./probes, prints one line per probe, exits 1 on any FAIL.
// Usage: node redteam/run.mjs [area ...]   (areas: conformance, security, limits, web, logs)
const AREAS = ['conformance', 'security', 'web', 'limits', 'logs'];
const pick = process.argv.slice(2).length ? process.argv.slice(2) : AREAS;
const BASE = process.env.BASE_URL ?? 'http://localhost:3000';
const ctx = { BASE, WEB: process.env.WEB_URL ?? 'http://localhost:8080', LOG_CMD: process.env.LOG_CMD ?? '', secrets: [] };

let fails = 0;
let passes = 0;
let skips = 0;
ctx.check = (name, ok, expected, got, spec) => {
  if (ok) passes++;
  else fails++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  expected ${expected} (SPEC.md:${spec})  got ${got}`);
};
ctx.skip = (name, why) => {
  skips++;
  console.log(`SKIP  ${name}  ${why}`);
};
ctx.req = async (method, path, { body, headers = {}, raw, base = BASE } = {}) => {
  const init = { method, headers: { ...headers } };
  if (raw !== undefined) init.body = raw;
  else if (body !== undefined) {
    init.body = JSON.stringify(body);
    init.headers['content-type'] ??= 'application/json';
  }
  const res = await fetch(base + path, init);
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    /* not JSON */
  }
  return { status: res.status, headers: res.headers, text, json };
};
ctx.errShape = (r) => !!r.json?.error && typeof r.json.error.code === 'string' && typeof r.json.error.message === 'string' && Array.isArray(r.json.error.details);

const health = await fetch(`${BASE}/health`).catch(() => null);
if (!health || health.status !== 200) {
  console.error(`App not reachable at ${BASE}/health. Start it first (docker compose up -d --build).`);
  process.exit(2);
}
const meta = await (await fetch(`${BASE}/meta`)).json();
ctx.meta = meta;
ctx.tor = meta.areas_index.find((a) => a.unit === 'tor_nbhd');
ctx.mis = meta.areas_index.find((a) => a.unit === 'mis_area');
// Phase 2 cities (absent from fixture builds): area pages are served for every city in the index (FR-18).
ctx.others = ['brampton', 'durham'].map((c) => meta.areas_index.find((a) => a.city === c)).filter(Boolean);

for (const area of pick) {
  const mod = await import(`./probes/${area}.mjs`);
  console.log(`\n== ${area}`);
  await mod.default(ctx);
}
console.log(`\n${passes} passed, ${fails} failed, ${skips} skipped`);
process.exit(fails ? 1 : 0);
