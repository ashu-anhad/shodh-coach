# One Academy developer commands. Run `make help` for the list.
SHELL := /bin/bash
.DEFAULT_GOAL := help

COMPOSE := docker compose -f infra/docker-compose.yml
API := cd api && uv run
WEB := cd web && npm run

.PHONY: help install services services-down dev api web worker beat test test-api test-web \
	lint format migrate migration api-client seed

help: ## Show this help
	@grep -E '^[a-zA-Z_-]+:.*?## ' $(MAKEFILE_LIST) | awk 'BEGIN {FS = ":.*?## "}; {printf "  %-14s %s\n", $$1, $$2}'

install: ## Install API and web dependencies
	cd api && uv sync
	cd web && npm ci

services: ## Start Postgres, Redis, Mailpit and MinIO (Docker) and create the bucket
	$(COMPOSE) up -d --wait postgres redis mailpit minio
	$(COMPOSE) up minio-init

services-down: ## Stop the Docker services (data volumes are kept)
	$(COMPOSE) down

dev: services migrate ## Start Docker services, then API, worker, beat and web with reload
	@trap 'kill 0' INT TERM EXIT; \
	$(MAKE) --no-print-directory api & \
	$(MAKE) --no-print-directory worker & \
	$(MAKE) --no-print-directory beat & \
	$(MAKE) --no-print-directory web & \
	wait

api: ## API dev server on :8000
	$(API) uvicorn app.main:app --reload --host 127.0.0.1 --port 8000

web: ## Web dev server on :5173 (proxies /api to :8000)
	$(WEB) dev

worker: ## Celery worker
	$(API) celery -A app.worker:celery_app worker --loglevel=INFO --concurrency=2

beat: ## Celery beat scheduler
	$(API) celery -A app.worker:celery_app beat --loglevel=INFO --schedule=/tmp/oa-celerybeat-schedule

test: test-api test-web ## Run pytest and vitest

test-api:
	$(API) pytest --cov=app --cov-report=term-missing:skip-covered

test-web:
	$(WEB) test

lint: ## ruff + eslint + tsc
	$(API) ruff check .
	$(API) ruff format --check .
	$(WEB) lint
	$(WEB) typecheck

format: ## Auto-format Python and TypeScript
	$(API) ruff check --fix .
	$(API) ruff format .
	cd web && npx prettier --write .

migrate: ## Apply migrations
	$(API) alembic upgrade head

migration: ## Autogenerate a migration: make migration name="add courses"
	@test -n "$(name)" || (echo 'usage: make migration name="<message>"' && exit 1)
	$(API) alembic revision --autogenerate -m "$(name)"

api-client: ## Regenerate web/app/lib/api/schema.d.ts from the FastAPI schema
	$(API) python scripts/export_openapi.py openapi.json
	$(WEB) api-client

seed: ## Roles, permissions, PhD stages, business settings, first super admin
	$(API) python -m app.seed
