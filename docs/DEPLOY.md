# Deploying GTA Atlas to atlas.zilpelwar.com

Atlas runs on Ankur's Hetzner server (arm64, Ubuntu 24.04) beside other containers (Immich, Paperless and others),
behind **Nginx Proxy Manager** (NPM) and Cloudflare. It publishes **no host ports**: its web container joins NPM's
Docker network as `atlas-web`. The server has **no git checkout**: a handful of files from this repo are copied to
`/root/gta-atlas` with `deploy/push.sh`, and the images come from GHCR. Every night at 05:00 `deploy/update.sh` pulls
the `main` images and restarts Atlas only if they changed (D-186, D-187, D-188).

```mermaid
flowchart LR
  dev[Merge to main] --> gha[images.yml builds app, web, db for amd64 + arm64, tags SHA and main] --> ghcr[(GHCR)]
  mac[Your Mac: deploy/push.sh] -->|scp compose files, scripts, cron| files[/root/gta-atlas]
  cron[cron 05:00: deploy/update.sh] -->|docker compose pull, read:packages token| ghcr
  cron --> stack
  user[Browser] -->|HTTPS| cf[Cloudflare] --> npm[Nginx Proxy Manager :443] -->|proxy network, atlas-web:8080| stack
  subgraph stack[compose project gta-atlas]
    web[web nginx] --> app[app API] --> db[(Postgres + PostGIS)]
  end
```

## What goes where on the server

| Thing | Where |
|---|---|
| Compose files | `/root/gta-atlas/docker-compose.yml`, `docker-compose.prod.yml`, `docker/db-init.sql` |
| Scripts and cron | `/root/gta-atlas/deploy/` (`update.sh`, `install-cron.sh`, `atlas.cron`) |
| Secrets and settings | `/root/gta-atlas/.env`, mode 600, from `deploy/env.production.example` (`ATLAS_TAG=main`) |
| Scheduled jobs | root's crontab, the block between `# BEGIN gta-atlas` and `# END gta-atlas` |
| Data | Docker volumes `gta-atlas_db-data`, `gta-atlas_atlas-data`, `gta-atlas_atlas-raw` |
| Logs | `/var/log/gta-atlas.log` (cron jobs and updates) |
| Backups | `/var/backups/gta-atlas` (weekly, kept 28 days) |
| Ports on the host | none |

## One-time setup

Run on the server as root unless a step says "Mac". `docker compose version` must be 2.24 or newer.

**1. DNS.** In Cloudflare, an `A` record for `atlas` to the server's IP, like the other subdomains.

**2. Copy the files (Mac, from this checkout).**

```bash
git pull
deploy/push.sh root@<server>          # SSH_OPTS="-i ~/.ssh/<key>" deploy/push.sh root@<server> for a specific key
```

**3. Registry login.** Images are private. Create a GitHub classic token with only `read:packages`, then:

```bash
docker login ghcr.io -u azilpelwar      # paste the token as the password
```

**4. Settings.**

```bash
cd /root/gta-atlas
cp deploy/env.production.example .env && chmod 600 .env
sed -i "s/^POSTGRES_PASSWORD=.*/POSTGRES_PASSWORD=$(openssl rand -hex 24)/" .env
docker inspect nginx-proxy-app-1 --format '{{range $k, $v := .NetworkSettings.Networks}}{{$k}} {{end}}'
```

If the last command does not print `nginx-proxy_default`, put what it printed in `PROXY_NETWORK=` in `.env`.

**5. Start.** The first start seeds sample data (about 20 s).

```bash
docker compose pull && docker compose up -d --wait
docker compose exec web wget -qO- http://127.0.0.1:8080/api/health      # {"status":"ok"}
```

**6. Nginx Proxy Manager.** Hosts → Proxy Hosts → Add Proxy Host:

| Tab | Setting |
|---|---|
| Details | Domain `atlas.zilpelwar.com` · Scheme `http` · Forward Hostname `atlas-web` · Port `8080` · Block Common Exploits on |
| SSL | The Cloudflare origin certificate (SSL Certificates → Add → Custom) · Force SSL on. Cloudflare SSL/TLS mode: Full (strict) |
| Advanced | `access_log off;` (step 7) |

**7. Search privacy check (required, D-171).** NPM's default access log records full URLs, including
`/api/search?q=<address>`. `access_log off;` turns it off for this host only; Atlas's own web container still logs
paths without query strings. Check once:

```bash
curl -s "https://atlas.zilpelwar.com/api/search?q=zqxmarker$RANDOM" >/dev/null                       # Mac
docker exec nginx-proxy-app-1 sh -c 'grep -rl zqxmarker /data/logs/ || echo "clean"'           # server: clean
```

**8. Swap, first data build and scheduled jobs:** see "Data refresh and backups" below.

## Updating

| Task | How |
|---|---|
| New code on main | Nothing to do: the 05:00 job pulls it. To update now: `/root/gta-atlas/deploy/update.sh` |
| Changed compose files, scripts or cron in the repo | Mac: `deploy/push.sh root@<server>`; then on the server `deploy/install-cron.sh` if `atlas.cron` changed, and `docker compose up -d --wait` if a compose file changed |
| Hold or roll back a version | `ATLAS_TAG=<commit SHA>` in `.env`, then `docker compose pull && docker compose up -d --wait`; set it back to `main` to follow main again |
| What ran last night | `grep atlas-update /var/log/gta-atlas.log | tail` |
| App logs | `cd /root/gta-atlas && docker compose logs --tail 100 app web` |

`deploy/update.sh` asks the registry whether `main` (and the db tag) point at new images; `docker compose pull` only
downloads layers when they do. If nothing changed it logs `no new version; skipped` and exits. Otherwise it restarts,
checks `/api/health` through the web container and, if that fails, puts the previous images back and restarts again.
It shares the pipeline jobs' lock, so it never restarts Atlas in the middle of a data build.

## Data refresh and backups

Real data comes from the pipeline, which runs from cron on the server. Until the first live build, the site shows
the bundled sample data.

**Safeguards (D-181).** The server has 7.5 GB of RAM shared with Immich and Paperless, and a full live build peaks
near 8 GB of Node heap. Every pipeline job therefore runs in the `pipeline` service of `docker-compose.prod.yml`, never
in the live `app` container:

| Guard | Setting | Effect |
|---|---|---|
| RAM cap | `mem_limit: 4g` | The build can never take more than 4 GB of RAM; the rest of its heap goes to swap |
| RAM + swap cap | `memswap_limit: 11g` | Past 11 GB the kernel kills the build container, not anything else |
| OOM priority | `oom_score_adj: 1000` | If the whole server runs short, the build is killed first |
| CPU | `cpus: 1`, `nice 15`, `ionice idle` | Other containers always win CPU and disk |
| One at a time | `flock -n` | A job still running makes the next one skip, never stack |
| Live data | staged build + approve | A failed or killed build leaves the live version as it was (D-127, D-172) |

Override the caps in `.env` with `PIPELINE_MEM_LIMIT`, `PIPELINE_MEMSWAP_LIMIT` and `PIPELINE_CPUS` if needed.

**1. Swap.** The caps need swap to exist. An 8 GB swapfile on the disk, with a low `vm.swappiness` so the other apps
stay in RAM unless memory actually runs short:

```bash
fallocate -l 8G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile
echo '/swapfile none swap sw 0 0' >> /etc/fstab
echo 'vm.swappiness=10' > /etc/sysctl.d/90-swap.conf && sysctl --system >/dev/null
swapon --show && free -h      # Swap: 8.0Gi
```

`docker info 2>&1 | grep -i 'swap limit'` must print nothing. A "No swap limit support" warning means the swap cap is
ignored; Ubuntu 24.04 supports it by default.

**2. First build by hand**, at a quiet time, watching `free -h` and `docker stats` in a second terminal. Expect it to
be slow, because part of its heap lives in swap.

```bash
cd /root/gta-atlas
nice -n 15 ionice -c3 docker compose run --rm pipeline node dist/pipeline/run.js build --mode live
docker compose run --rm pipeline node dist/pipeline/run.js versions          # note the new version
docker compose run --rm pipeline node dist/pipeline/run.js approve <version>
```

If it was killed (`docker compose run` exits with 137, or `dmesg | grep -i oom`), nothing users see changed. Then the
fix is to make the broadband loader stream its files instead of reading them whole.

**3. Scheduled jobs.** `deploy/atlas.cron`, all at night, Toronto time: backup Sunday 02:30 (kept 28 days), small
weekly build Monday 03:00, full monthly build on the 2nd at 03:30, code update every night at 05:00, digest and
release watch at 07:00. `deploy/install-cron.sh` installs it and replaces any earlier Atlas lines, so run it again
after every change to `atlas.cron`:

```bash
timedatectl set-timezone America/Toronto
/root/gta-atlas/deploy/install-cron.sh
```

Logs go to `/var/log/gta-atlas.log`, and `docker compose run --rm pipeline node dist/pipeline/run.js report` shows why
any source failed. Copy `/var/backups/gta-atlas` off the server, for example with Hetzner's backup option or `rsync`
to your Mac. Use `deploy/atlas.cron` on this server instead of `config/schedule.cron`, which runs jobs in the
uncapped `app` service.

## Docker UI: Portainer CE

Portainer shows every container on the host, including ones started outside Compose. Run it on the server's
loopback only, and reach it through an SSH tunnel:

```bash
docker volume create portainer_data
docker run -d --name portainer --restart=always -p 127.0.0.1:9443:9443 \
  -v /var/run/docker.sock:/var/run/docker.sock -v portainer_data:/data portainer/portainer-ce:lts
```

On your Mac: `ssh -L 9443:127.0.0.1:9443 root@<server>`, then open https://localhost:9443 and create the admin user
within 5 minutes (Portainer locks first-time setup after that). Portainer has full control of Docker, which means
root on the server. Keep it off the internet. Atlas shows there as stack `gta-atlas`. Change Atlas through
the repo and `deploy/push.sh` rather than Portainer's stack editor, so the repo stays the source of truth.

## Security notes

- **Who can deploy:** anyone who can merge to `main`. Protect `main` (pull request and green CI required).
- **What the server holds:** a `read:packages` token. GitHub holds no key to the server.
- **Image tags are commit SHAs** but GHCR tags can be overwritten by anyone with package write access (only this
  repo's workflows). Pinning by digest would close that; not done yet.
- **Ports published by your other containers** (2283, 3000, 5000, 8000, 8099, and NPM's admin on 81) listen on
  every interface. Docker inserts its own firewall rules, so `ufw` does not block them. Only a Hetzner Cloud Firewall
  does. On your Mac, `nc -vz -w3 <server-ip> 81` shows whether NPM's admin is reachable from the internet. A Hetzner
  Cloud Firewall that allows only 22, 80 and 443 inbound closes all of them, and you can still reach the admin
  pages through an SSH tunnel as for Portainer.
- `.github/workflows/deploy.yml` (manual SSH promotion) is not used on this server: don't run it or add `PROD_*`
  secrets. The staging job in `images.yml` skips itself while `STAGING_*` secrets are unset. Pin a SHA in `.env`
  instead.
