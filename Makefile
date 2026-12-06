# Harness Makefile — targets assume the app was created with /scaffold.
# Ports and the health route live in harness.env; the scripts read it (scripts/harness-env.sh).
.PHONY: up down logs db test lint typecheck check e2e redteam load fresh-clone auto auto-status

# Local work always uses the same compose files, so `make db` and `make up` never disagree and recreate each other's
# containers. docker-compose.dev.yml only publishes Postgres on 127.0.0.1:DB_DEV_PORT for tests. A fresh clone
# (`docker compose up`, `make fresh-clone`) uses the base file alone.
COMPOSE := docker compose -f docker-compose.yml $(if $(wildcard docker-compose.dev.yml),-f docker-compose.dev.yml)

up:            ## start app + db (dev: base + dev override)
	$(COMPOSE) up --build

down:          ## stop and remove volumes
	$(COMPOSE) down -v

logs:
	$(COMPOSE) logs -f app

db:            ## start only Postgres, published on 127.0.0.1:DB_DEV_PORT for local tests
	$(COMPOSE) up -d --wait db

test: db
	npm test

lint:
	npm run lint

typecheck:
	npm run typecheck

check: db      ## lint + typecheck + tests — the definition of done
	./scripts/check.sh

e2e: db       ## UI only: Playwright end-to-end + axe (starts API and web dev servers itself)
	@[ -f web/package.json ] || { echo "No web/ — this project has no UI."; exit 0; }
	npm --prefix web run e2e

redteam:       ## black-box attacks on the running app (written by /redteam; make up first)
	@[ -x redteam/run.sh ] || { echo "No redteam/run.sh yet: run /redteam in Claude Code first."; exit 1; }
	./redteam/run.sh

load:          ## k6 benchmark on an isolated, freshly seeded stack (own compose project + volume); see load/bench.sh
	./load/bench.sh

fresh-clone:   ## prove a fresh clone starts with only `docker compose up`, within BOOT_TIMEOUT
	./scripts/fresh-clone-check.sh

auto:          ## auto mode, headless: preflight, then every step with claude -p (scripts/autopilot.sh; rerun to resume)
	./scripts/autopilot.sh

auto-status:   ## auto mode progress, open blockers, estimated spend
	./scripts/autopilot.sh status
