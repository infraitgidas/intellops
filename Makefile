# IntellOps — Makefile
# PI+D+i | Grupo GIDAS | UTN FrLP | Equipo InfraIT
#
# Comandos esenciales:
#   make setup      → Prepara el entorno
#   make up         → Levanta servicios
#   make test       → Corre tests
#   make lint       → Corre linters

.PHONY: setup up down test test-unit test-integration test-cov test-contract test-down ci lint lock clean help migrate makemigrations fe-install fe-lint fe-test fe-build fe-e2e smoke e2e-ci load prod-up prod-down prod-ps prod-logs prod-smoke prod-fe prod-backup

# Entorno reproducible de testing (ISS-S2-05): imagen con dependencias fijadas
# (requirements/dev.lock) + Postgres efímero, aislado del stack de dev.
export HOST_UID := $(shell id -u)
export HOST_GID := $(shell id -g)
TEST_COMPOSE = docker compose -f docker-compose.test.yml
TEST_RUN = $(TEST_COMPOSE) run --rm --build tests

# `docker-compose.yml` exige JWT_SECRET (ISS-C-05): sin default público, todo
# `docker compose` sobre ese archivo aborta si falta, incluso `down`, `ps` y
# `logs`, que no firman nada. Esos targets usan un valor de relleno cuando la
# variable no está en el entorno ni en `.env`; `up`, `migrate` y compañía NO:
# necesitan el secreto real (`cp .env.example .env`, o `make setup`).
COMPOSE_NO_SECRET = JWT_SECRET=$${JWT_SECRET:-unused-by-this-command}

help:
	@echo "IntellOps — Comandos disponibles"
	@echo "  make setup          → Construye imágenes y prepara entorno"
	@echo "  make up             → Levanta servicios con Docker Compose"
	@echo "  make down           → Detiene servicios"
	@echo "  make migrate        → Aplica migraciones pendientes (alembic upgrade head)"
	@echo "  make makemigrations m=\"mensaje\" → Genera una nueva migración"
	@echo "  make ci             → Pipeline completo del CI en el entorno de testing (lint + unit + suite + cobertura)"
	@echo "  make test           → Corre toda la suite (unit + integration)"
	@echo "  make test-unit      → Solo tests unitarios (sin DB, rápido)"
	@echo "  make test-integration → Solo tests de integración (Postgres)"
	@echo "  make test-cov       → Suite completa con cobertura (gate 70%, HTML en htmlcov/)"
	@echo "  make test-contract  → Contract tests (schemathesis, OpenAPI 3.1)"
	@echo "  make test-down      → Elimina contenedores y DB efímera del entorno de testing"
	@echo "  make smoke          → Smoke E2E sobre la stack real (build + flujo completo + stub de Telegram)"
	@echo "  make e2e-ci         → Lo mismo que el job e2e del CI (perfil smoke + intervalos de 5 s + smoke)"
	@echo "  make load           → Carga estándar k6 de la ingesta (10 VUs, 1 min) → reports/k6-summary.json"
	@echo "  make lint           → Linters (flake8 + pylint)"
	@echo "  make lock           → Regenera requirements/dev.lock desde pyproject.toml (uv)"
	@echo "  make clean          → Limpia artefactos"
	@echo "  make logs           → Logs de servicios"
	@echo "  --- Producción (VM GIDAS, docs/operations/deploy-gidas.md) ---"
	@echo "  make prod-up        → Build + levanta la stack con docker-compose.prod.yml"
	@echo "  make prod-down / prod-ps / prod-logs"
	@echo "  make prod-smoke     → Smoke E2E y restaura la config real de .env"
	@echo "  make prod-fe        → Build de la SPA (en contenedor node:22) y copia a $(PROD_WEB_ROOT)"
	@echo "  make prod-backup    → pg_dump a /var/backups/intellops"

setup:
	@test -f .env || { cp .env.example .env && echo "→ .env creado desde .env.example (valores de dev; para un despliegue real ver docs/operations/deploy-v1.0.md)"; }
	docker compose build
	docker compose run --rm intellops-core python -c "print('✅ Entorno listo')"

up:
	docker compose up -d
	@echo "✅ IntellOps stack corriendo (intellops-core, intellops-db, intellops-ai-engine, intellops-comms)"
	@echo "   API: http://localhost:8000"
	@echo "   Docs: http://localhost:8000/docs"
	@echo "   Health: http://localhost:8000/health"

down:
	$(COMPOSE_NO_SECRET) docker compose down

migrate:
	docker compose run --rm intellops-core alembic upgrade head

makemigrations:
	docker compose run --rm intellops-core alembic revision -m "$(m)"

logs:
	$(COMPOSE_NO_SECRET) docker compose logs -f

# Todos los targets de test/lint corren en el entorno de testing, no en el
# contenedor de dev: misma imagen y mismos pasos que el CI.
ci:
	$(TEST_RUN)

test:
	$(TEST_RUN) sh -c "alembic upgrade head && pytest"

test-unit:
	$(TEST_COMPOSE) run --rm --build --no-deps tests pytest -m unit

test-integration:
	$(TEST_RUN) sh -c "alembic upgrade head && pytest -m integration"

test-cov:
	$(TEST_RUN) sh -c "alembic upgrade head && pytest --cov --cov-report=term-missing --cov-report=html"

test-contract:
	$(TEST_RUN) sh -c "alembic upgrade head && pytest tests/test_contract.py"

test-down:
	$(TEST_COMPOSE) down -v --remove-orphans

# Smoke E2E (ISS-C-01): levanta la stack de docker-compose.yml con los
# intervalos de los workers en 5 s y el stub de Telegram (`intellops-telegram-stub`,
# profile `smoke`), y apunta el proveedor de Telegram al stub por el DNS del
# compose. Después corre el flujo completo. `SMOKE_NO_BUILD=1` reusa las
# imágenes ya construidas. Bajar todo (stub incluido):
# `docker compose --profile smoke down`. Ver docs/operations/smoke-e2e.md.
# `JWT_SECRET` es obligatorio en el compose (ISS-C-05): el smoke usa el del
# entorno o, si no hay, uno propio de la stack efímera del smoke (no es un
# valor de despliegue).
SMOKE_ENV = \
	JWT_SECRET=$${JWT_SECRET:-smoke-only-jwt-secret-not-for-deploy-0123456789abcdef} \
	INTELLOPS_RULES_INTERVAL_SECONDS=5 \
	INTELLOPS_COMMS_INTERVAL_SECONDS=5 \
	INTELLOPS_COMMS_TELEGRAM_BOT_TOKEN=smoke-token \
	INTELLOPS_COMMS_TELEGRAM_CHAT_ID=smoke-chat \
	INTELLOPS_COMMS_TELEGRAM_API_BASE=http://intellops-telegram-stub:8099

smoke:
	$(SMOKE_ENV) sh -c 'set -e; if [ "$$SMOKE_NO_BUILD" = "1" ]; then \
		docker compose --profile smoke up -d; \
		else docker compose --profile smoke up -d --build; fi; \
		python3 scripts/smoke.py'

# E2E del CI (ISS-C-03, LT-1/D1): el mismo comando que el job `e2e`, sin
# atajos. Levanta la stack con el perfil `smoke` y los intervalos de los
# workers en 5 s, y corre el smoke de C.1. Un fallo acá frena el PR: el job no
# declara `continue-on-error`.
e2e-ci:
	$(SMOKE_ENV) docker compose --profile smoke up -d --build
	python3 scripts/smoke.py

# Carga estándar (ISS-C-03, LT-3/LT-4): k6 corre en la imagen oficial —nada que
# instalar en el repo— dentro de la red del compose, así alcanza la API por DNS
# (`http://intellops-core:8000`) sin depender de que el host acepte tráfico de
# contenedores. La red se resuelve desde `docker compose ps`, sin hardcodear el
# nombre del proyecto. El summary queda en `reports/k6-summary.json` (ignorado
# por git). Overrides: `make load VUS=20 DURATION=30s`. Ver
# docs/operations/load-test.md.
K6_IMAGE = grafana/k6:0.57.0
VUS ?= 10
DURATION ?= 1m

load:
	@mkdir -p reports
	@net=$$($(COMPOSE_NO_SECRET) docker compose ps --format json | python3 -c 'import json, sys; print(next(json.loads(l)["Networks"] for l in sys.stdin if l.strip()))'); \
	echo "→ k6 en la red $$net (VUS=$(VUS), DURATION=$(DURATION))"; \
	docker run --rm -i --network "$$net" \
		--user "$(HOST_UID):$(HOST_GID)" \
		-v "$$PWD/load:/scripts:ro" \
		-v "$$PWD/reports:/reports" \
		-e BASE_URL=$${BASE_URL:-http://intellops-core:8000} \
		-e ADMIN_EMAIL=$${ADMIN_EMAIL:-admin@intellops.local} \
		-e ADMIN_PASSWORD=$${ADMIN_PASSWORD:-admin-dev-password} \
		-e VUS=$(VUS) \
		-e DURATION=$(DURATION) \
		$(K6_IMAGE) run --summary-export=/reports/k6-summary.json /scripts/ingest.js

# --- Producción: VM del GIDAS (Rocky 10, SELinux) ---------------------------
# Siempre con el override: sin bind mounts de dev, API en 127.0.0.1:8000 detrás
# de nginx (/api/). Runbook: docs/operations/deploy-gidas.md.
PROD_COMPOSE = docker compose -f docker-compose.yml -f docker-compose.prod.yml
PROD_WEB_ROOT ?= /var/www/intellops
NODE_IMAGE = node:22-alpine

prod-up:
	@test -f .env || { echo "✗ falta .env: ver docs/operations/deploy-gidas.md §4"; exit 1; }
	$(PROD_COMPOSE) up -d --build

prod-down:
	$(PROD_COMPOSE) down

prod-ps:
	$(PROD_COMPOSE) ps

prod-logs:
	$(PROD_COMPOSE) logs -f --tail=200

# Smoke E2E sobre la stack de producción. `make smoke` NO sirve en la VM: usa
# sólo docker-compose.yml, que vuelve a montar ./src sin `:z` (SELinux lo
# niega). Pasa o falle, al final saca el stub y recrea los servicios con la
# configuración real de `.env` (intervalos de 60 s, Telegram real). Deja en la
# base una aplicación `smoke-<ts>`. Con el Admin semilla ya rotado:
# `SMOKE_ADMIN_PASSWORD=... make prod-smoke`.
prod-smoke:
	@test -f .env || { echo "✗ falta .env"; exit 1; }
	@rc=0; \
	$(SMOKE_ENV) sh -c '$(PROD_COMPOSE) --profile smoke up -d --build && python3 scripts/smoke.py' || rc=$$?; \
	echo "→ restaurando la configuración real de .env"; \
	$(PROD_COMPOSE) --profile smoke rm -sf intellops-telegram-stub; \
	$(PROD_COMPOSE) up -d; \
	exit $$rc

# SPA: build dentro de un contenedor Node 22 (no hace falta Node en la VM) con
# la API relativa `/api`, así funciona por IP o por cualquier alias. Copia el
# resultado al docroot de nginx y reetiqueta para SELinux.
prod-fe:
	docker run --rm --user "$(HOST_UID):$(HOST_GID)" -e HOME=/tmp \
		-e VITE_API_BASE_URL=/api \
		-v "$$PWD/src/frontend:/app:z" -w /app $(NODE_IMAGE) \
		sh -c "npm ci && npm run build"
	sudo mkdir -p $(PROD_WEB_ROOT)
	sudo rsync -a --delete src/frontend/dist/ $(PROD_WEB_ROOT)/
	sudo restorecon -R $(PROD_WEB_ROOT)
	@echo "✅ SPA publicada en $(PROD_WEB_ROOT)"

prod-backup:
	INTELLOPS_DIR="$$PWD" bash deploy/gidas/backup.sh

lint:
	$(TEST_COMPOSE) run --rm --build --no-deps tests sh -c "flake8 src/ tests/ && pylint src/ --fail-under=9.0 --fail-on=W,E"

# SPA React (ISS-B-05): build estático, no es un contenedor del compose
# (ADR-0010). Node ≥ 22 (`src/frontend/.nvmrc`); corre en el host, no en Docker.
fe-install:
	cd src/frontend && npm ci

fe-lint:
	cd src/frontend && npm run lint

fe-test:
	cd src/frontend && npm test

fe-build:
	cd src/frontend && npm run build && npm run check-size

fe-e2e:
	cd src/frontend && npm run test:e2e

# Requiere uv (https://docs.astral.sh/uv/); corre la versión fijada en
# UV_VERSION (la misma que setup-uv en .github/workflows/ci.yml) para que el
# lock salga idéntico en cualquier máquina. Hashes de todas las plataformas
# (x86_64 y ARM). Mantiene los pins existentes salvo que cambie pyproject.toml
# (forzar upgrade: make lock UV_FLAGS=--upgrade).
UV_VERSION = 0.9.5
lock:
	uvx uv@$(UV_VERSION) pip compile pyproject.toml --extra dev \
		--python-version 3.11 --python-platform x86_64-manylinux_2_28 \
		--generate-hashes --custom-compile-command "make lock" --quiet \
		$(UV_FLAGS) -o requirements/dev.lock

clean:
	$(COMPOSE_NO_SECRET) docker compose down -v
	$(TEST_COMPOSE) down -v --remove-orphans
	find . -type d -name "__pycache__" -exec rm -rf {} + 2>/dev/null || true
	find . -type f -name "*.pyc" -delete
	rm -rf .pytest_cache htmlcov .coverage coverage.xml reports
