---
description: "Attack the running app from outside: spec conformance, security, concurrency, idempotency, limits, fresh boot, load"
argument-hint: "[focus area, optional]"
---

# /redteam

Arguments: $ARGUMENTS

You are now the attacker and the judges' hidden test suite. Your goal is to make this app fail. Work **black-box**
against the running app over HTTP, not by reading the code. Expectations come from **SPEC.md** (quote the line),
never from docs/API.md or the tests, because those were written from the same reading of the spec that may be wrong.
Use `docs/harness/FAILURE-DRILL.md` as the checklist. Run it once mid-way (after the core slices) and again before
`/release`. If arguments are given, focus on that area but still do step 1.
**Context budget:** a full run is large. Keep one probe file per area (`redteam/probes/<area>.mjs`) and, once the
suite exists, run `/redteam <area>` one area per session (commit and `/clear` between) instead of all areas at once.

0. **Target.** Port, health route and body come from `harness.env` (`APP_PORT`, `HEALTH_PATH`, `HEALTH_BODY`), never
   from a default in this file. Start the app with short timers and the test-only outbound allowlist
   (`harness/rules/correctness.md` "Timers are configuration", `harness/rules/security.md` SSRF block) so expiry,
   retries and webhook delivery can be observed; write the exact env you used at the top of `docs/REDTEAM.md`.
1. **Fresh boot.** `docker compose down -v`, then `docker compose up -d --build`. Time until `HEALTH_PATH` returns
   exactly `HEALTH_BODY`; read the
   logs for errors or warnings. Restart the app container (`docker compose restart app`) and confirm it comes back
   and data survives. Anything that needs a manual step is a failure.
2. **Write the attacks as a repeatable script** in `redteam/` (`redteam/run.sh` calling a Node script that uses `fetch`
   against `BASE_URL`; `run.sh` sources `scripts/harness-env.sh` and defaults it to `http://localhost:$APP_PORT`, and
   imports one module per area from `redteam/probes/`). It creates its own users and data, prints one line per
   probe (`PASS|FAIL  <probe>  expected <x> (SPEC.md:<line>)  got <y>`) and exits non-zero on any FAIL.
   `make redteam` runs it.
3. **Spec conformance.** For every status code, error code, field name, limit, default, unit and TTL that SPEC.md
   states, send the request that should trigger it, including just inside and just outside each limit.
4. **Security.** Two users: user B on every one of user A's resources (read, update, delete, list filters) → 404.
   Tokens: none, garbage, tampered payload, `alg: none`, wrong secret, expired → 401. Mass assignment of
   server-owned fields. Injection strings in every string field and query param. Body over the size limit, malformed
   JSON, wrong content type, invalid UUIDs, huge or negative pagination. Login timing for unknown vs known email.
   If `web/` exists: stored XSS through any field the UI renders.
4b. **Feature-specific attacks.** For every feature SPEC.md has, run the matching block of "Feature-specific
   attacks" in `harness/rules/security.md`: SSRF on every user-supplied URL (private, link-local, IPv6, decimal and
   octal IPs, redirects to them), formula injection in CSV exports, magic bytes and polyglots on uploads, token
   guessing and reuse. Run a local receiver for outbound calls (webhooks) and check signature, retries, timeouts.
4c. **Log scan.** After the run, scan `docker compose logs app` for passwords, tokens, JWTs, card or account numbers,
   one-time codes and secrets the probes sent. Any hit is a FAIL.
5. **Concurrency and idempotency.** Fire 50–200 parallel requests at the same scarce resource (last seat, same
   balance, same hold). Replay the same request with the same idempotency key, sequentially and in parallel; replay
   without the key. Then run the invariant queries in `load/verify.sql` (no oversell, no negative values, no
   duplicates, totals add up).
6. **Time.** Anything with a TTL or expiry: just before, at, and just after the boundary (use the test clock or a
   short configured TTL). Timezone offsets in inputs.
7. **Change requests** (if `docs/CHANGE-REQUESTS.md` exists): requests in the old format still work, and data
   created before each CR's migration still reads and updates correctly.
8. **Short load.** `make load` with the thresholds from `/load-test`; note p95 and error rate.
9. **Fix and report.** For every FAIL: add a regression test in `test/`, fix the code, rerun `make check` and
   `make redteam` until clean. Write `docs/REDTEAM.md`: date, a table `probe | expected (SPEC line) | before | after`,
   anything you could not fix or chose to accept (with why), and the load numbers.
10. Do not commit. Start your reply with the review flag
    (🔴 REVIEW CAREFULLY: the FAIL → fixed list, every accepted or unfixed item, and any expectation where you
    had to interpret the spec), then the summary, then the "Ready to commit" block with suggested message
    `test(redteam): <summary>`.
