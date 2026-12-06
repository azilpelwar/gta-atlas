#!/usr/bin/env bash
# Black-box attacks on the running app (docs/REDTEAM.md). Start it first: `docker compose up -d --build`.
# BASE_URL: the API (default http://localhost:$APP_PORT). WEB_URL: the nginx container (default
# http://localhost:$WEB_PORT; web probes are skipped if it is not up). LOG_CMD: prints the API's logs for the log scan
# (default `docker compose logs app web`). Exits non-zero on any FAIL.
#
# The report limit (5 per 10 minutes per IP) would turn most report probes into 429s, so a full run is two passes:
#   1. REPORT_RATE_LIMIT_MAX=1000 docker compose up -d app && ./redteam/run.sh conformance security web logs
#   2. docker compose up -d app   (back to the defaults, fresh in-memory limits) && ./redteam/run.sh limits
set -euo pipefail
cd "$(dirname "$0")/.."
# shellcheck disable=SC1091
source scripts/harness-env.sh
export BASE_URL="${BASE_URL:-http://localhost:${APP_PORT}}"
export WEB_URL="${WEB_URL:-http://localhost:${WEB_PORT}}"
export LOG_CMD="${LOG_CMD:-docker compose logs --no-color app web}"
exec node redteam/run.mjs "$@"
