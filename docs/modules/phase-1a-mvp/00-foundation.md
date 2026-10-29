# 00 · Foundation

**Day:** 1
**Goal:** a working skeleton of both apps, local services, CI and a bare staging server, so every later module ships straight to staging.
**BRD:** NFR-17 (modular codebase, tests, CI/CD, staging), NFR-18 (logging, error tracking), NFR-19 (documentation), SEC-07 (secrets not in code)

## Scope

| In | Deferred |
|---|---|
| Repo, both app skeletons, Docker Compose, CI, generated API client, staging server, Sentry wiring | Production infrastructure (module 13) |

## Step 1: Repository

1. `git init`, default branch `main`. Work on short-lived feature branches merged by PR.
2. Add `.gitignore` (Python, Node, `.env*`, `.venv`, `node_modules`, `dist`, `build`), `.editorconfig`.
3. Add root `README.md` (how to run locally) and `CLAUDE.md` holding:
   - Stack summary and repo layout (copy from `docs/modules/README.md`)
   - Commands (`make dev`, `make test`, `make api-client`)
   - Conventions (money in paise, sync SQLAlchemy, error shape, permission codes)
   - A pointer to `docs/timeline.md` and the module guides
4. Add `Makefile` with targets: `dev`, `api`, `web`, `worker`, `beat`, `test`, `lint`, `migrate`, `migration name=...`, `api-client`, `seed`.

## Step 2: API skeleton (`api/`)

1. Initialise with `uv init` on Python 3.12. Dependencies:
   - Runtime: `fastapi`, `uvicorn[standard]`, `pydantic-settings`, `sqlalchemy>=2`, `psycopg[binary]`, `alembic`, `redis`, `celery`, `structlog`, `sentry-sdk[fastapi,celery]`, `argon2-cffi`, `authlib`, `httpx`, `itsdangerous`, `boto3`, `jinja2`, `weasyprint`, `qrcode`, `python-slugify`
   - Dev: `pytest`, `pytest-cov`, `ruff`, `factory-boy`, `freezegun`
2. `app/core/config.py`: a `Settings(BaseSettings)` class read from env vars and `.env`:
   `ENV`, `DATABASE_URL`, `REDIS_URL`, `SECRET_KEY`, `APP_BASE_URL`, `SENTRY_DSN`, `AWS_REGION`, `S3_PRIVATE_BUCKET`, `S3_ENDPOINT_URL` (MinIO locally, empty for AWS), `SES_FROM_EMAIL`, `MUX_TOKEN_ID`, `MUX_TOKEN_SECRET`, `MUX_SIGNING_KEY_ID`, `MUX_SIGNING_PRIVATE_KEY`, `MUX_WEBHOOK_SECRET`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `PAYMENT_PROVIDER` (`mock` or `razorpay`), `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `GITHUB_DISPATCH_TOKEN`, `SCAN_UPLOADS` (default true; set false locally to skip ClamAV), `MAINTENANCE_MODE` (when true, every route except `/api/health` and webhooks returns 503 with a maintenance message; used by the rollback and restore runbooks).
   Commit `.env.example` with every key and no real values.
3. `app/core/db.py`: engine, `SessionLocal`, `Base` (DeclarativeBase), and `TimestampMixin` (`id` UUID PK, `created_at`, `updated_at` with server defaults and `onupdate`). Add a `get_db` dependency that yields one session per request.
4. `app/core/errors.py`: an `AppError(code, message, status)` exception and handlers that return the shared error shape. Also map `RequestValidationError` to `validation_error` with field details.
5. `app/core/logging.py`: structlog JSON output in staging/prod and pretty console locally. Middleware adds `request_id` to every log line and response header.
6. `app/main.py`: `create_app()` registers middleware (request ID, session loader added in module 02), error handlers, and routers. Add `GET /api/health` that checks the DB and Redis and returns `{"status": "ok"}`.
7. Initialise Sentry when `SENTRY_DSN` is set, with environment tags.
8. `app/worker.py`: a Celery app with `broker=REDIS_URL`, `task_acks_late=True`, `task_reject_on_worker_lost=True`, JSON serializer, autodiscovery of `app.modules.*.tasks`, and an empty `beat_schedule`. Add a `ping` task.

## Step 3: Migrations

1. `alembic init alembic`. Point `env.py` at `Base.metadata` and `Settings.DATABASE_URL`, and import all module models so autogenerate sees them.
2. Set `compare_type=True`. Name constraints with a naming convention on `Base.metadata` so migrations are stable.
3. First migration enables extensions: `pgcrypto`, `pg_trgm`, `citext`.

## Step 4: Web skeleton (`web/`)

1. Create with the React Router v7 framework template (TypeScript, Vite).
2. Add Tailwind CSS, `@tanstack/react-query`, `react-hook-form`, `zod`, `@hookform/resolvers`, `openapi-fetch`, and dev deps `openapi-typescript`, `vitest`, `@testing-library/react`, `eslint`, `prettier`.
3. In `react-router.config.ts`, set `ssr: false` and a `prerender` function (filled in by module 04).
4. In `vite.config.ts`, proxy `/api` to `http://localhost:8000`.
5. Module 01 builds the layout and design system on top.

## Step 5: Local services

`infra/docker-compose.yml`:

| Service | Image | Port | Purpose |
|---|---|---|---|
| postgres | `postgres:16` | 5432 | main DB; volume `pgdata` |
| redis | `redis:7` | 6379 | sessions, cache, Celery broker |
| mailpit | `axllent/mailpit` | 1025 SMTP, 8025 UI | catches all local email |
| minio | `minio/minio` | 9000 API, 9001 console | S3-compatible local file storage (decision 2026-10-30); volume `miniodata` |
| minio-init | `minio/mc` | none | one-shot: creates the `oa-private` bucket and sets CORS for `http://localhost:5173`, then exits |

The API's S3 client uses `S3_ENDPOINT_URL` when it's set (`http://localhost:9000` locally, with the MinIO root user and password as `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY`), and real AWS S3 when it's empty (staging and production). Use path-style addressing for MinIO.

The API, worker, beat and web run natively for fast reload (`make dev` starts all of them). Locally, the email sender in module 10 uses SMTP to Mailpit when `ENV=local`.

## Step 6: Typed API client

1. `make api-client` runs a script that starts the app in-process, writes `openapi.json`, then runs `openapi-typescript openapi.json -o web/app/lib/api/schema.d.ts`.
2. `web/app/lib/api/client.ts` creates an `openapi-fetch` client with `credentials: "include"` and middleware that adds `X-CSRF-Token` from the `oa_csrf` cookie on unsafe methods.
3. Commit `schema.d.ts`. CI regenerates it and fails if it differs (drift check).

## Step 7: CI (GitHub Actions)

`.github/workflows/ci.yml`, triggered on PRs and pushes to `main`:

- **api job:** Postgres and Redis service containers → `uv sync` → `ruff check` → `ruff format --check` → `alembic upgrade head` → `pytest --cov`
- **web job:** `npm ci` → `eslint` → `tsc --noEmit` → `vitest run` → `react-router build`
- **contract job:** regenerate the API client and `git diff --exit-code`

## Step 8: Staging server (bare)

A single EC2 instance in ap-south-1 is enough for weeks 1–3. Production is built properly in week 4 (module 13).

1. Launch `t3.medium` with Ubuntu LTS and Docker. Attach an Elastic IP. Point `staging.<domain>` at it.
2. `infra/staging/docker-compose.yml` runs: `postgres`, `redis`, `api` (uvicorn with `--proxy-headers`), `worker`, `beat`, and `caddy`. Caddy serves the built web app as static files, proxies `/api/*` to `api:8000`, and handles TLS automatically.
3. Build the `api` Docker image from `api/Dockerfile` (multi-stage, slim, non-root user, WeasyPrint system libraries installed).
4. `.github/workflows/deploy-staging.yml`, on push to `main`: build and push the image to GHCR, build the web app, then SSH to the server to pull the image, upload `web/build/client`, run `alembic upgrade head`, and `docker compose up -d`.
5. Keep staging secrets in a `.env` on the server, readable only by the deploy user. They are never committed.
6. Restrict SSH to your IP. Lock staging behind Caddy basic auth until launch so search engines don't index it.

## Tests

- `GET /api/health` returns 200 with DB and Redis up.
- Error handler returns the shared shape for `AppError` and validation errors.
- Celery `ping` task runs eagerly in tests (`task_always_eager=True` in the test settings).

## Done when

- [ ] `make dev` brings up the API, worker, beat and web locally, and `/api/health` is OK through the Vite proxy
- [ ] CI passes on a PR with all three jobs
- [ ] A merge to `main` deploys to `https://staging.<domain>` automatically
- [ ] Sentry receives a test error from staging
- [ ] `CLAUDE.md` and `.env.example` are committed
