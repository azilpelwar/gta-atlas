# Spec check

The Phase 1 build passed every test while nine layers were grey on real data: their sources had no live download
URL, and tests run on fixtures. This check catches that. It runs after every live build and before every release.

## 1. Data coverage (automatic)

```sh
DATABASE_URL=postgres://app:app@127.0.0.1:55432/app npm run spec-check -- --out docs/audit/SPEC-CHECK-REPORT.md
# or against a staged build:   npm run spec-check -- --version v20261206-15 --out ...
```

`pipeline/audit/spec-check.ts` reads what the product promises and asks the built data version what it holds:

| Promise | Read from | Checked |
|---|---|---|
| Dock and panel layers, per city | `config/layers.yaml` (`units` per city) | share of populated main areas with a value |
| Panel metrics and People panel breakdowns | `web/src/lib/sections.ts` | same, in every city unless narrowed |
| Overlays and point layers | `config/spec-check.yaml` | row count in the build |
| Sources | `config/sources.yaml` and the build report | no live URL, failed, stale |

`config/spec-check.yaml` narrows a promise only with the spec line that allows it (for example, KSI is Toronto only).
A value counts when at least 90% of a city's populated main areas have it. The script exits 1 when any promise is
unmet and writes a markdown report listing each gap with its sources' state.

## 2. Requirement audit (by hand, with the report as evidence)

`docs/SPEC-AUDIT.md` has one row per requirement ID in `SPEC.md` and `docs/specs/PHASE-2.md`:
`| ID | SPEC line | Requirement | Status | Evidence |`. Status is one of delivered, partial, worked-around,
fixture-only, missing, deferred, planned. `delivered` needs evidence from the real data or the running app (the
report above, a live screenshot, an end-to-end test). A gap ships only when its Evidence says `accepted: <ref>`
(a decision or blocker id).

## 3. Publication gate (automatic, D-172)

`approve` runs section 1 against the exact version it is about to publish whenever that version came from a live
build, by hand (`run.js approve <v>`) or from cron (`build --approve`). Every gap must appear in
`config/spec-check.yaml` `accepted:` with the decision or blocker that accepts it:

```yaml
accepted:
  - { key: new_units_5y, cities: [durham], ref: D-149, why: "Durham municipalities publish no building permit file" }
```

Any other gap blocks the publication: the live version does not change, the build ends `blocked` (exit 1, alert
email), and the gate report is written to `<data>/<version>/spec-check.md` and `data_versions.report.gate`.
`run.js check <v>` runs the gate on a staged version without publishing. Fixture builds and `rollback` skip it.

## When to run it

- Automatically before every live publication (section 3). By hand with `run.js check <v>` after a live build.
- Before opening a release PR: the report goes in the PR description.
- After a spec or change request: add the new IDs to `docs/SPEC-AUDIT.md` as `planned`.
