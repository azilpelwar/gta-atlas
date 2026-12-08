# Screenshots

This folder is for images that something in the repo points at. Every PNG here has at least one of these jobs:

| Job | Files | Referenced from |
|---|---|---|
| README gallery | `map.png`, `area-panel.png`, `compare.png`, `mississauga-dark.png`, `areas.png`, `mobile.png`, `p2-*.png` | [README.md](../../README.md) |
| Spec audit evidence | `polish/dock-french-1440.png`, `polish/dock-focus-dark-1440.png` (FR-05, FR-22), plus README images cited by US-01, US-03, US-10, FR-09, FR-22 | [SPEC-AUDIT.md](../SPEC-AUDIT.md) |

`p21-*.png` (Phase 2.1 live-data captures) are not linked from any document yet. They were left in place on
purpose; link them or move them out under the rule below.

## One-off captures do not go here

Before/after comparisons, review shots for a single change, and captures at extra widths or themes are useful for
a day and then go stale as the UI moves on. Keep them out of Git:

- **Automated captures** (Playwright e2e) go to `.harness/screenshots/`, which is gitignored. CI uploads that
  folder as a build artifact, so a reviewer can download it from the run.
- **Manual review captures** go to the project's shared screenshots folder outside the repo, in a subfolder named
  after the change (for example `screenshots/polish/` for the D-162 desktop polish). Link them from the pull request
  or the review thread, not from repo docs.

Add an image here only when a repo document (README, SPEC-AUDIT, a decision) links to it, and remove it in the same
change that drops the last link. Git history keeps every removed image.
