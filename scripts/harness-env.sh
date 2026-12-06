#!/usr/bin/env bash
# Source me: `. "$(dirname "$0")/harness-env.sh"`. Exports every KEY=value from harness.env that is not already set
# in the environment (so `APP_PORT=4000 make redteam` still wins). Values may be wrapped in single quotes.
_harness_env="${HARNESS_ENV_FILE:-$(git rev-parse --show-toplevel 2>/dev/null || pwd)/harness.env}"
if [ -f "$_harness_env" ]; then
  while IFS= read -r _line || [ -n "$_line" ]; do
    case "$_line" in ''|\#*) continue ;; esac
    _k="${_line%%=*}"; _v="${_line#*=}"
    _v="${_v#\'}"; _v="${_v%\'}"
    [ -z "${!_k+x}" ] && export "$_k=$_v"
  done < "$_harness_env"
fi
: "${APP_PORT:=3000}" "${HEALTH_PATH:=/health}" "${HEALTH_BODY:={\"status\":\"ok\"\}}" "${BOOT_TIMEOUT:=180}"
: "${WEB_PORT:=8080}" "${DB_DEV_PORT:=55432}" "${BENCH_PORT:=18080}"
export APP_PORT HEALTH_PATH HEALTH_BODY BOOT_TIMEOUT WEB_PORT DB_DEV_PORT BENCH_PORT
unset _harness_env _line _k _v
