#!/usr/bin/env bash
# GTA Atlas nightly update (docs/DEPLOY.md, D-188). Run by deploy/atlas.cron at 05:00, or by hand any time.
#
# Lightweight: `docker compose pull` only asks the registry whether the tags in .env (ATLAS_TAG, default `main`;
# DB_TAG, default `main`) point at new images, and downloads layers only when they do. If every image is the one
# already running, it logs "no new version" and exits. Otherwise it restarts with the new images, checks
# /api/health through the web container, and on failure puts the previous images back and restarts again.
# Needs no git checkout and no deploy key: only the files in /root/gta-atlas and the GHCR login.
set -uo pipefail

ATLAS_DIR=${ATLAS_DIR:-/root/gta-atlas}
SERVICES=(db app web)
WAIT_SECONDS=${WAIT_SECONDS:-300}

log() { printf '%s atlas-update: %s\n' "$(date '+%F %T')" "$*"; }
cd "$ATLAS_DIR" || { log "error: no install at $ATLAS_DIR"; exit 1; }

# The image a service is configured to run (services' own `image:`, from .env), read from compose's JSON.
image_of() {
  docker compose config --format json 2>/dev/null \
    | python3 -c 'import json,sys; print(json.load(sys.stdin)["services"][sys.argv[1]]["image"])' "$1"
}
running_id() { local c; c=$(docker compose ps -q "$1" 2>/dev/null); [ -n "$c" ] && docker inspect -f '{{.Image}}' "$c" 2>/dev/null; }
tag_id() { docker image inspect -f '{{.Id}}' "$1" 2>/dev/null; }
healthy() { docker compose exec -T web wget -qO- http://127.0.0.1:8080/api/health 2>/dev/null | grep -q '"status":"ok"'; }

declare -A IMAGE OLD
for s in "${SERVICES[@]}"; do
  IMAGE[$s]=$(image_of "$s")
  OLD[$s]=$(running_id "$s" || true)
done

if ! docker compose pull -q "${SERVICES[@]}" 2>&1; then
  log "error: pull failed (registry or login?); nothing changed"
  exit 1
fi

changed=()
for s in "${SERVICES[@]}"; do
  [ "$(tag_id "${IMAGE[$s]}")" != "${OLD[$s]}" ] && changed+=("$s")
done
if [ ${#changed[@]} -eq 0 ]; then
  log "no new version; skipped"
  exit 0
fi

log "new images for: ${changed[*]}; restarting"
if docker compose up -d --wait --wait-timeout "$WAIT_SECONDS" && healthy; then
  for s in "${changed[@]}"; do [ -n "${OLD[$s]}" ] && docker image rm "${OLD[$s]}" >/dev/null 2>&1; done
  log "updated and healthy"
  exit 0
fi

log "error: new version is not healthy; rolling back"
for s in "${changed[@]}"; do
  [ -n "${OLD[$s]}" ] && docker tag "${OLD[$s]}" "${IMAGE[$s]}"
done
if docker compose up -d --wait --wait-timeout "$WAIT_SECONDS" && healthy; then
  log "rolled back to the previous images; the next run tries the new version again (see: docker compose logs app web)"
else
  log "error: rollback is not healthy either; check: docker compose ps; docker compose logs app web db"
fi
exit 1
