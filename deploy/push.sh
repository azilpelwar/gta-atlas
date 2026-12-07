#!/usr/bin/env bash
# Run on your Mac, from this checkout: copy every file the server needs to it (docs/DEPLOY.md, D-188).
# The server has no git checkout; this is how repo changes to compose files, scripts and cron reach it.
#   deploy/push.sh root@<server>            (SSH_OPTS="-i ~/.ssh/key" deploy/push.sh ... for a specific key)
# It never touches the server's .env, data volumes or crontab; run deploy/install-cron.sh there after cron changes.
set -euo pipefail
HOST=${1:?usage: deploy/push.sh root@<server> [install dir, default /root/gta-atlas]}
DIR=${2:-/root/gta-atlas}
# shellcheck disable=SC2086
SSH_OPTS=${SSH_OPTS:-}
cd "$(dirname "$0")/.."

ssh $SSH_OPTS "$HOST" "mkdir -p '$DIR/docker' '$DIR/deploy'"
scp $SSH_OPTS docker-compose.yml docker-compose.prod.yml "$HOST:$DIR/"
scp $SSH_OPTS docker/db-init.sql "$HOST:$DIR/docker/"
scp $SSH_OPTS deploy/update.sh deploy/install-cron.sh deploy/atlas.cron deploy/env.production.example "$HOST:$DIR/deploy/"
ssh $SSH_OPTS "$HOST" "chmod 755 '$DIR/deploy/update.sh' '$DIR/deploy/install-cron.sh'"
echo "Copied to $HOST:$DIR. If deploy/atlas.cron changed, run on the server: $DIR/deploy/install-cron.sh"
