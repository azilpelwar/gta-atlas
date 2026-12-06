# Deploying GTA Atlas to atlas.zilpelwar.com

This server is shared with other containers (Immich, Paperless and others) behind **Nginx Proxy Manager** (NPM). Atlas
publishes **no host ports**. Its web container joins NPM's Docker network, and NPM serves `atlas.zilpelwar.com` with
HTTPS. New commits on `main` deploy themselves: the server checks every 5 minutes and **pulls**. Nothing on GitHub
can log in to the server (D-179).

```mermaid
flowchart LR
  dev[Merge to main] --> gha[images.yml builds app + web images, tag = commit SHA] --> ghcr[(GHCR)]
  timer[atlas-deploy.timer, every 5 min, on the server] -->|git fetch main, read-only deploy key| gh[(GitHub repo)]
  timer -->|docker compose pull, read:packages token| ghcr
  timer --> stack
  user[Browser] -->|HTTPS| npm[Nginx Proxy Manager :443] -->|proxy network, atlas-web:8080| stack
  subgraph stack[compose project gta-atlas]
    web[web nginx] --> app[app API] --> db[(Postgres + PostGIS)]
  end
```

## What goes where on the server

| Thing | Where |
|---|---|
| Checkout (compose files, config, cron) | `/opt/gta-atlas` (detached at the live commit) |
| Secrets and settings | `/opt/gta-atlas/.env`, mode 600, from `deploy/env.production.example` |
| Deploy script | `/usr/local/bin/atlas-deploy` (a copy of `deploy/atlas-deploy.sh`) |
| Deploy state (live, previous, pinned, failed) | `/var/lib/gta-atlas/` |
| Timer | `atlas-deploy.timer` + `atlas-deploy.service` in `/etc/systemd/system/` |
| Data | Docker volumes `gta-atlas_db-data`, `gta-atlas_atlas-data`, `gta-atlas_atlas-raw` |
| Ports on the host | none (`docker-compose.prod.yml` removes 3000 and 8080) |

## One-time setup

Run as root on the server unless a step says "on your Mac". Each step can be checked before the next.

**0. Check Docker Compose.** `docker compose version` must be 2.24 or newer (the override uses `!reset`).

**1. DNS.** In your DNS provider, add `atlas` as you did for your other subdomains: an `A` record to the server's
IPv4 address (and `AAAA` if the others have one). On your Mac, `dig +short atlas.zilpelwar.com` should print the
server's address before step 8.

**2. Read-only deploy key**, so the server can read the repo and nothing more:

```bash
ssh-keygen -t ed25519 -N '' -C gta-atlas-server -f /root/.ssh/gta_atlas_deploy
cat /root/.ssh/gta_atlas_deploy.pub
cat >> /root/.ssh/config <<'EOF'
Host github-gta-atlas
  HostName github.com
  User git
  IdentityFile /root/.ssh/gta_atlas_deploy
  IdentitiesOnly yes
EOF
```

Paste the `.pub` line at github.com/azilpelwar/gta-atlas → Settings → Deploy keys → Add deploy key. Leave
**Allow write access** off.

**3. Clone.**

```bash
git clone git@github-gta-atlas:azilpelwar/gta-atlas.git /opt/gta-atlas
```

**4. Registry login (read only).** The repo is private, so its images are too. On github.com → Settings →
Developer settings → Personal access tokens (classic), create a token with only `read:packages`. Then:

```bash
docker login ghcr.io -u azilpelwar      # paste the token as the password
```

Docker keeps it in `/root/.docker/config.json`. It can pull images and do nothing else.

**5. Settings.**

```bash
cd /opt/gta-atlas
cp deploy/env.production.example .env && chmod 600 .env
sed -i "s/^POSTGRES_PASSWORD=.*/POSTGRES_PASSWORD=$(openssl rand -hex 24)/" .env
docker inspect nginx-proxy-app-1 --format '{{range $k, $v := .NetworkSettings.Networks}}{{$k}} {{end}}'
```

The last command prints NPM's network. If it is not `nginx-proxy_default`, put the printed name in `PROXY_NETWORK=`
in `.env`.

**6. Install the deploy script and timer.**

```bash
install -m 755 deploy/atlas-deploy.sh /usr/local/bin/atlas-deploy
cp deploy/systemd/atlas-deploy.service deploy/systemd/atlas-deploy.timer /etc/systemd/system/
systemctl daemon-reload
```

**7. First deploy, then turn on auto-deploy.**

```bash
atlas-deploy auto                  # deploys main's newest commit (first start seeds sample data, ~20 s)
atlas-deploy status                # live: <sha>
systemctl enable --now atlas-deploy.timer
```

If `auto` says the images are not built yet, check the Images workflow on GitHub (Actions → Images) and run it again
when it is green.

**8. Nginx Proxy Manager.** Open NPM's admin (see "Security notes" below for reaching it safely) → Hosts → Proxy
Hosts → Add Proxy Host:

| Tab | Setting |
|---|---|
| Details | Domain `atlas.zilpelwar.com` · Scheme `http` · Forward Hostname `atlas-web` · Port `8080` · Block Common Exploits on · Websockets off |
| SSL | Request a new Let's Encrypt certificate · Force SSL on · HTTP/2 on · HSTS on |
| Advanced | `access_log off;` (see step 9) |

**9. Search privacy check (required, D-171).** NPM's default access log records full URLs, including
`/api/search?q=<address>` and `/api/nearby?lat=…&lng=…`. `access_log off;` in the Advanced tab turns it off for this
host only. Atlas's own web container still logs every request, with the path but without the query string. Check it
once:

```bash
# On your Mac: search for a made-up word
curl -s "https://atlas.zilpelwar.com/api/search?q=zqxmarker$RANDOM" >/dev/null
# On the server: the word must not appear in any proxy log
docker exec nginx-proxy-app-1 sh -c 'grep -rl zqxmarker /data/logs/ || echo "clean: no query strings in NPM logs"'
cd /opt/gta-atlas && docker compose logs web | grep -c zqxmarker   # expect 0
```

The NPM error log for this host still uses NPM's default level. If Atlas is down, an upstream error line can quote a
request line with its query. That only happens during an outage, and NPM offers no per-host setting to change it.

**10. Smoke test.**

```bash
curl -s https://atlas.zilpelwar.com/api/health          # {"status":"ok"}
curl -sI https://atlas.zilpelwar.com/ | head -1          # HTTP/2 200
```

## Every day

| Task | Command (on the server) |
|---|---|
| What is live | `atlas-deploy status` |
| Deploy log | `journalctl -u atlas-deploy --since today` |
| App logs | `cd /opt/gta-atlas && docker compose logs --tail 100 app web` |
| Roll back one deploy (and stop following main) | `atlas-deploy rollback` |
| Deploy a specific commit and hold it | `atlas-deploy pin <sha>` |
| Follow main again | `atlas-deploy unpin` |
| Pause auto-deploy | `systemctl stop atlas-deploy.timer` |

A deploy that does not come up healthy within 5 minutes rolls back to the previous commit by itself. The timer then
skips that commit until a newer one lands on main. Because `.env` sets `COMPOSE_FILE`, a plain `docker compose ...`
in `/opt/gta-atlas` always uses the production override and the live tag.

When `deploy/atlas-deploy.sh` changes in the repo, `atlas-deploy status` says so. Reinstall it with the `install`
line from step 6.

## Data refresh and backups

`config/schedule.cron` has the refresh, digest and backup lines, written for `/opt/gta-atlas`. They work unchanged
with this setup. Set the server's time zone to Toronto first (`timedatectl set-timezone America/Toronto`), because
the cron times are local. Hold off on the monthly full build for now. A full live build currently needs about 8 GB
of Node heap, and this server has 7.5 GB of RAM with no swap, shared with Immich and Paperless. Copy
`/var/backups/gta-atlas` off the server, for example with Hetzner's backup option or `rsync` to your Mac.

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
root on the server. Keep it off the internet. Atlas shows there as stack `gta-atlas`. Deploy Atlas through
`atlas-deploy` rather than Portainer's stack editor, so the deploy state stays correct.

## Security notes

- **Who can deploy:** anyone who can merge to `main`. Protect `main` (pull request and green CI required).
- **What the server holds:** a read-only deploy key and a `read:packages` token. GitHub holds no key to the server.
- **Image tags are commit SHAs** but GHCR tags can be overwritten by anyone with package write access (only this
  repo's workflows). Pinning by digest would close that; not done yet.
- **Ports published by your other containers** (2283, 3000, 5000, 8000, 8099, and NPM's admin on 81) listen on
  every interface. Docker inserts its own firewall rules, so `ufw` does not block them. Only a Hetzner Cloud Firewall
  does. On your Mac, `nc -vz -w3 <server-ip> 81` shows whether NPM's admin is reachable from the internet. A Hetzner
  Cloud Firewall that allows only 22, 80 and 443 inbound closes all of them, and you can still reach the admin
  pages through an SSH tunnel as for Portainer.
- `.github/workflows/deploy.yml` (manual SSH promotion) is not used on this server: don't run it or add `PROD_*`
  secrets. The staging job in `images.yml` skips itself while `STAGING_*` secrets are unset. Use
  `atlas-deploy pin <sha>` instead.
