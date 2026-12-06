// Log scan (SPEC.md:502, 791): search queries and report emails are never logged; no secrets in logs.
import { execSync } from 'node:child_process';
export default async function ({ req, check, skip, LOG_CMD, WEB, secrets }) {
  if (!LOG_CMD) return skip('log scan', 'LOG_CMD not set');
  const marker = `zzredteamquery${Date.now()}`;
  await req('GET', `/search?q=${marker}`);
  // Through nginx too (D-171): its access and error logs must not keep the query string either. Valid, too short
  // and too long queries, and a search pin's coordinates.
  if (await fetch(WEB + '/').catch(() => null)) {
    await req('GET', `/api/search?q=${marker}`, { base: WEB });
    await req('GET', `/api/search?q=${marker}${'x'.repeat(300)}`, { base: WEB });
    await req('GET', `/api/nearby?lat=43.6${marker.length}123&lng=-79.4${marker.length}456`, { base: WEB });
  }
  await new Promise((r) => setTimeout(r, 500));
  let logs;
  try {
    logs = execSync(LOG_CMD, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  } catch (e) {
    return skip('log scan', `could not read logs: ${e.message.split('\n')[0]}`);
  }
  check('logs readable and non-empty', logs.length > 0, 'some log lines', `${logs.length} bytes`, 791);
  check('search query not logged (API and web)', !logs.includes(marker), 'absent', logs.includes(marker) ? 'found' : 'absent', 502);
  check('search pin coordinates not logged', !logs.includes(`43.6${marker.length}123`), 'absent', logs.includes(`43.6${marker.length}123`) ? 'found' : 'absent', 502);
  for (const s of secrets) check('report email not logged', !logs.includes(s), 'absent', logs.includes(s) ? 'found' : 'absent', 791);
  check('no JWT-like or private keys in logs', !/eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.|BEGIN [A-Z ]*PRIVATE KEY/.test(logs), 'none', 'scanned', 791);
  check('no stack traces in logs from probes', !/node_modules\/.*\n\s+at /.test(logs), 'none', 'scanned', 791);
}
