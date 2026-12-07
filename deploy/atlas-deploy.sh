#!/usr/bin/env bash
# GTA Atlas pull-based deploy for one server (docs/DEPLOY.md, D-181).
#
# Installed as /usr/local/bin/atlas-deploy (a copy, so a checkout never rewrites the script while it runs) and
# started once a day by deploy/systemd/atlas-deploy.timer; after a merge, run `atlas-deploy now` to deploy at once
# (D-185). Nothing connects in to the server: it reads the
# newest commit on main with a read-only deploy key, and pulls that commit's images from GHCR once
# .github/workflows/images.yml has pushed them.
#
#   atlas-deploy now            deploy main's newest commit now, waiting up to 20 min for its images to finish building
#   atlas-deploy auto           deploy main's newest commit if its images exist and it is not live (the daily timer)
#   atlas-deploy deploy <sha>   deploy one commit now (its images must exist)
#   atlas-deploy rollback       go back to the previous deploy and pin it, so auto stops moving forward
#   atlas-deploy pin <sha>      deploy <sha> and pin it
#   atlas-deploy unpin          let auto follow main again
#   atlas-deploy status         live commit, previous commit, pin, last failure
#
# A deploy that does not come up healthy is rolled back to the previous commit, and auto skips that commit until
# main moves on. Migrations are additive (harness rule), so older code runs against a newer schema.
set -euo pipefail

ATLAS_DIR=${ATLAS_DIR:-/opt/gta-atlas}
STATE_DIR=${STATE_DIR:-/var/lib/gta-atlas}
WAIT_SECONDS=${WAIT_SECONDS:-300}

log() { printf '%s atlas-deploy: %s\n' "$(date -u +%FT%TZ)" "$*"; }
die() { log "error: $*"; exit 1; }

cd "$ATLAS_DIR" || die "no checkout at $ATLAS_DIR"
[ -f .env ] || die "$ATLAS_DIR/.env is missing (copy deploy/env.production.example)"
mkdir -p "$STATE_DIR"

exec 9>"$STATE_DIR/lock"
flock -n 9 || { log "another deploy is running; skipping"; exit 0; }

PREFIX=$(sed -n 's/^ATLAS_IMAGE_PREFIX=//p' .env | tail -n1)
[ -n "$PREFIX" ] || die "ATLAS_IMAGE_PREFIX is not set in .env"

state() { cat "$STATE_DIR/$1" 2>/dev/null || true; }
put() { printf '%s\n' "$2" > "$STATE_DIR/$1"; }

set_tag() {
  if grep -q '^ATLAS_TAG=' .env; then sed -i "s/^ATLAS_TAG=.*/ATLAS_TAG=$1/" .env; else printf 'ATLAS_TAG=%s\n' "$1" >> .env; fi
}

fetch_main() { git fetch --quiet origin main && git rev-parse FETCH_HEAD; }

check_sha() { [[ "$1" =~ ^[0-9a-f]{7,40}$ ]] || die "not a commit SHA: $1"; }

resolve() {
  git rev-parse --verify --quiet "$1^{commit}" || die "unknown commit $1 (not on main yet?)"
}

images_exist() {
  docker manifest inspect "$PREFIX-app:$1" >/dev/null 2>&1 && docker manifest inspect "$PREFIX-web:$1" >/dev/null 2>&1
}

healthy() {
  docker compose exec -T web wget -qO- http://127.0.0.1:8080/api/health 2>/dev/null | grep -q '"status":"ok"'
}

# Called inside `if`, where set -e is off, so every step is chained explicitly.
start() {
  git -c advice.detachedHead=false checkout --quiet --detach "$1" \
    && set_tag "$1" \
    && docker compose pull --quiet app web \
    && docker compose up -d --no-build --wait --wait-timeout "$WAIT_SECONDS" \
    && healthy
}

prune_images() {
  local keep_a keep_b
  keep_a=$(state current); keep_b=$(state previous)
  docker image ls --format '{{.Repository}}:{{.Tag}}' \
    | grep -E "^$PREFIX-(app|web):[0-9a-f]{40}$" \
    | grep -v -e ":$keep_a\$" -e ":${keep_b:-none}\$" \
    | xargs -r docker image rm >/dev/null 2>&1 || true
}

deploy() {
  local sha=$1 prev
  prev=$(state current)
  if [ "$sha" = "$prev" ]; then log "$sha is already live"; return 0; fi
  images_exist "$sha" || die "images for $sha are not in GHCR (yet)"
  log "deploying $sha (live: ${prev:-none})"
  if start "$sha"; then
    [ -n "$prev" ] && put previous "$prev"
    put current "$sha"
    rm -f "$STATE_DIR/failed"
    log "$sha is live and healthy"
    prune_images
    return 0
  fi
  put failed "$sha"
  if [ -n "$prev" ]; then
    log "$sha did not come up healthy; rolling back to $prev"
    start "$prev" || die "rollback to $prev is not healthy either; check: docker compose ps; docker compose logs app"
    log "rolled back to $prev"
  fi
  die "deploy of $sha failed (see: docker compose logs app web)"
}

cmd=${1:-status}
case "$cmd" in
  auto)
    if [ -s "$STATE_DIR/pinned" ]; then log "pinned to $(state pinned); not following main"; exit 0; fi
    target=$(fetch_main)
    [ "$target" = "$(state current)" ] && exit 0
    if [ "$target" = "$(state failed)" ]; then log "$target failed before; waiting for a newer commit"; exit 0; fi
    if ! images_exist "$target"; then log "main is at $target but its images are not built yet; next daily check tomorrow (or run: atlas-deploy now)"; exit 0; fi
    deploy "$target"
    ;;
  now)
    if [ -s "$STATE_DIR/pinned" ]; then die "pinned to $(state pinned); run 'atlas-deploy unpin' first"; fi
    target=$(fetch_main)
    if [ "$target" = "$(state current)" ]; then log "main ($target) is already live"; exit 0; fi
    waited=0
    until images_exist "$target"; do
      [ "$waited" -ge "${NOW_WAIT_SECONDS:-1200}" ] && die "images for $target are still not in GHCR after ${waited}s; check GitHub Actions → Images"
      log "waiting for the images of $target to finish building (${waited}s)"
      sleep 30; waited=$((waited + 30))
    done
    deploy "$target"
    ;;
  deploy)
    [ $# -eq 2 ] || die "usage: atlas-deploy deploy <sha>"
    check_sha "$2"
    fetch_main >/dev/null
    deploy "$(resolve "$2")"
    ;;
  pin)
    [ $# -eq 2 ] || die "usage: atlas-deploy pin <sha>"
    check_sha "$2"
    fetch_main >/dev/null
    sha=$(resolve "$2")
    deploy "$sha"
    put pinned "$sha"
    log "pinned to $sha; run 'atlas-deploy unpin' to follow main again"
    ;;
  rollback)
    prev=$(state previous)
    [ -n "$prev" ] || die "no previous deploy recorded"
    deploy "$prev"
    put pinned "$prev"
    log "pinned to $prev; run 'atlas-deploy unpin' to follow main again"
    ;;
  unpin)
    rm -f "$STATE_DIR/pinned"
    log "unpinned; the daily check (or 'atlas-deploy now') follows main again"
    ;;
  status)
    printf 'live:     %s\nprevious: %s\npinned:   %s\nfailed:   %s\n' \
      "$(state current)" "$(state previous)" "$(state pinned)" "$(state failed)"
    if ! cmp -s "$0" "$ATLAS_DIR/deploy/atlas-deploy.sh" 2>/dev/null; then
      echo "note: the installed script differs from deploy/atlas-deploy.sh in the checkout; reinstall it (docs/DEPLOY.md)"
    fi
    ;;
  *)
    die "unknown command '$cmd' (now | auto | deploy <sha> | rollback | pin <sha> | unpin | status)"
    ;;
esac
