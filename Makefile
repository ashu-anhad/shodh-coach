# One Academy developer commands. Run `make help` for the list.
.DEFAULT_GOAL := help
.PHONY: help install dev build start lint typecheck test e2e check

help: ## Show this help
	@grep -E '^[a-zA-Z_-]+:.*?## ' $(MAKEFILE_LIST) | awk 'BEGIN {FS = ":.*?## "}; {printf "  %-12s %s\n", $$1, $$2}'

install: ## Install dependencies
	npm ci

dev: ## Start the app at http://localhost:3000
	npm run dev

build: ## Production build
	npm run build

start: ## Run the production build
	npm run start

lint: ## ESLint
	npm run lint

typecheck: ## TypeScript
	npm run typecheck

test: ## Unit tests (vitest)
	npm run test

e2e: ## Browser smoke test against a running dev server (needs Chrome)
	npm run e2e

check: lint typecheck test build ## Everything CI runs
