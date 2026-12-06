# Preflight

Everything only a human can provide, from SPEC.md. Nothing here is required for the build: each item has a local
alternative, so auto mode continues.

| Id | What | Why (SPEC.md) | How to provide | Status |
|---|---|---|---|---|
| P-1 | SMTP account for alerts and the report digest | §10 Report, FR-20, §16 Operations | `SMTP_URL`, `ALERT_EMAIL_TO`, `ALERT_EMAIL_FROM` in `.env` | optional: console mailer |
| P-2 | Contact email for the pipeline User-Agent | §16 Security "clear User-Agent with a contact email" | `PIPELINE_CONTACT_EMAIL` in `.env` | optional: UA without email |
| P-3 | Geocoder choice / own instance | D-05, D-112 | `GEOCODER`, `GEOCODER_URL` | optional: public Photon |
| P-4 | Server, DNS for atlas.zilpelwar.com, TLS proxy | §11 Hosting | owner's server | optional: local compose |
| P-5 | GitHub Actions secrets (registry token, SSH deploy key) | §16 CI/CD | repo settings | optional: workflows written, secrets unset |
| P-6 | StatCan census profile file (CT level) | §5 People panel, L06–L12 | download on a machine StatCan allows; place in `raw/statcan_census/` | optional: Toronto uses City profiles; CT values fixture-only until loaded |
| P-7 | Peel annual statistical report numbers | L01 Mississauga | manual entry in `config/peel-crime.yaml` (second-person check) | optional: fixture values, marked |
| P-8 | Pearson NEF 25 contour trace | L21, AC-18 | trace GeoJSON into `config/overlays/pearson-nef25.geojson` | optional: approximate trace, marked |
| P-9 | `test/human/` tests | §16 Owner's tests | write them yourself | optional, but the strongest check auto mode has |

<!-- preflight:begin -->
SMTP_URL optional console-mailer
PIPELINE_CONTACT_EMAIL optional ua-without-email
GEOCODER optional photon-public
<!-- preflight:end -->
