# Running the app locally (DB, backend, frontend)

How to start the database and supporting services, the FastAPI backend, and the React frontend on your own machine, and how to check each is up. For what to install first, see [`software-requirements.md`](software-requirements.md).

## Prerequisites (once)

1. **Docker running.** Open OrbStack (or Docker Desktop) so `docker` works. Check:
   ```bash
   docker info
   ```
   If you get `command not found`, add OrbStack to your PATH for the shell:
   ```bash
   export PATH="$HOME/.orbstack/bin:/opt/homebrew/bin:$PATH"
   ```
2. **Dependencies installed:**
   ```bash
   make install          # uv sync (API) + npm ci (web)
   cp api/.env.example api/.env
   ```
   The defaults in `api/.env` work locally; fill in a value only for an integration you actually use.

## Option A — everything in one command

```bash
make dev
```

This starts the **DB and services** (Postgres, Redis, Mailpit, MinIO), applies **migrations**, then runs the **backend** (API + Celery worker + beat) and the **frontend** together with reload. `Ctrl-C` stops them all.

Use Option B when you want each part in its own terminal (clearer logs, restart one without the others).

## Option B — start DB, backend, frontend separately

Run each block in its own terminal, in this order.

### 1. Database and services (DB)

```bash
make services         # Postgres, Redis, Mailpit, MinIO + create the MinIO bucket
make migrate          # apply Alembic migrations
```

`make services` runs the containers in the background and waits until they're healthy. They keep running until you stop them (`make services-down`). Re-run `make migrate` whenever new migrations are added.

Seed data (roles, PhD stages, the first admin) — once later modules add it:
```bash
make seed
```

### 2. Backend (BE) — FastAPI on :8000

```bash
make api              # uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```

Needs the DB from step 1. Features that use background jobs also need the worker and scheduler, each in its own terminal:
```bash
make worker           # Celery worker
make beat             # Celery beat (scheduled jobs)
```

### 3. Frontend (FE) — React (Vite) on :5173

```bash
make web              # npm run dev
```

The dev server proxies `/api/*` to the backend on :8000, so there is no CORS and you only open the one URL below.

## URLs

| URL | What |
|---|---|
| http://localhost:5173 | web app (open this one) |
| http://localhost:8000/docs | API docs (OpenAPI) |
| http://localhost:8000/api/health | backend health check |
| http://localhost:8025 | Mailpit — every email sent locally |
| http://localhost:9001 | MinIO console (local S3), login `minioadmin` / `minioadmin` |

## Check each part is up

```bash
docker compose -f infra/docker-compose.yml ps     # DB/services: all "healthy"
curl -s http://localhost:8000/api/health           # backend: {"status":"ok"}
curl -s -o /dev/null -w "%{http_code}\n" http://localhost:5173/   # frontend: 200
curl -s http://localhost:5173/api/health           # proxy FE->BE: {"status":"ok"}
```

On the home page, the line **"API: ok"** means the frontend is reaching the backend through the proxy.

## Stopping

- **Option A:** `Ctrl-C` in the `make dev` terminal.
- **Option B:** `Ctrl-C` in the `make api` / `make web` / worker / beat terminals, then stop the containers:
  ```bash
  make services-down        # stops containers; data volumes are kept
  ```

## Troubleshooting

| Symptom | Fix |
|---|---|
| `docker: command not found` | open OrbStack once; `export PATH="$HOME/.orbstack/bin:/opt/homebrew/bin:$PATH"` |
| Frontend unreachable for a few seconds after `make web` | Vite is optimizing dependencies on first start; wait for the `Local: http://localhost:5173/` line, then reload |
| Use `localhost`, not `127.0.0.1`, for the web app | the Vite dev server listens on `localhost`; `127.0.0.1` may refuse the connection |
| Home page shows `API: unavailable` | the backend isn't running or migrations aren't applied — do step 1 then step 2 |
| Port 5432 / 6379 / 8000 / 5173 already in use | stop the other process, or `make services-down` if old containers are still up |
| Backend errors about the database | run `make migrate`; if the schema is broken locally, `make services-down` then `make services && make migrate` |
