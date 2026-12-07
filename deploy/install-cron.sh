#!/usr/bin/env bash
# Install deploy/atlas.cron into root's crontab (D-188). Safe to run again: it first removes the previous GTA Atlas
# block, the lines of the older unmarked atlas.cron, and any other crontab line that mentions gta-atlas, then appends
# the current block. Every other line of the crontab is kept as it was.
set -euo pipefail
ATLAS_DIR=${ATLAS_DIR:-/root/gta-atlas}
CRON_FILE="$ATLAS_DIR/deploy/atlas.cron"
[ -f "$CRON_FILE" ] || { echo "missing $CRON_FILE"; exit 1; }

# Lines of the first, unmarked atlas.cron that do not mention gta-atlas themselves.
OLD_LINES=$(mktemp)
trap 'rm -f "$OLD_LINES"' EXIT
cat > "$OLD_LINES" <<'OLD'
# Times are server local time: set it with `timedatectl set-timezone America/Toronto`.
# Same cadence as config/schedule.cron (SPEC.md §10), all at night. Every pipeline job runs in the capped `pipeline`
# service (docker-compose.prod.yml), at low CPU and I/O priority, one at a time (flock): if one is still running, the
# next is skipped, not stacked. A failed or killed build leaves the live data version as it was.
SHELL=/bin/bash
PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
# Weekly (Monday 03:00): TPS crime and collisions, GTFS. Small and quick.
# Monthly full build (2nd of the month 03:30, so it never meets the Monday job's start on the 1st): the heavy one.
# Daily (07:00, 07:15): problem-report digest and census release watch. Light.
OLD

current=$(crontab -l 2>/dev/null || true)
kept=$(printf '%s\n' "$current" \
  | sed '/^# BEGIN gta-atlas/,/^# END gta-atlas/d' \
  | grep -v -i -e 'gta-atlas' -e 'gta atlas' \
  | grep -v -x -F -f "$OLD_LINES" \
  | cat -s || true)

{ [ -n "$kept" ] && printf '%s\n\n' "$kept"; cat "$CRON_FILE"; } | crontab -
echo "Installed. GTA Atlas lines now in the crontab:"
crontab -l | sed -n '/^# BEGIN gta-atlas/,/^# END gta-atlas/p' | grep -v '^#'
