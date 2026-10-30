# One Academy

Learning and support platform for PhD scholars (India). Requirements: `docs/brd.txt`. Plan and timeline: `docs/timeline.md`. Step-by-step module guides: `docs/modules/README.md`.

## Stack

- **web/**: React + TypeScript, Vite, React Router v7 (framework mode, `ssr: false`, build-time pre-render of public pages), TanStack Query, Tailwind CSS, react-hook-form + zod, openapi-fetch client generated from the API schema
- **api/**: Python 3.12, FastAPI, Pydantic v2, **synchronous** SQLAlchemy 2.0 (psycopg 3), Alembic, Celery + beat (Redis broker), structlog, Sentry
- **Data**: PostgreSQL 16, Redis 7, S3 (private bucket) + CloudFront; MinIO replaces S3 locally via `S3_ENDPOINT_URL`
- **Integrations**: Mux (video, signed playback), Razorpay (behind a `PaymentProvider` interface; `mock` provider locally), Amazon SES (Mailpit locally), Google OAuth (Authlib)
- **Hosting**: staging = single EC2 + Docker Compose + Caddy; production = AWS ap-south-1 (ECS Fargate, RDS, ElastiCache, CloudFront) via Terraform

## Commands

| Command | Does |
|---|---|
| `make dev` | start Postgres, Redis, Mailpit (Docker) and the API, worker, beat and web dev servers |
| `make test` | pytest + vitest |
| `make lint` | ruff + eslint + tsc |
| `make migration name=<msg>` | Alembic autogenerate |
| `make migrate` | apply migrations |
| `make api-client` | regenerate `web/app/lib/api/schema.d.ts` from the FastAPI OpenAPI schema |
| `make seed` | roles, permissions, PhD stages, business settings, first super admin |

Local URLs: web http://localhost:5173, API http://localhost:8000/api, API docs http://localhost:8000/docs, Mailpit http://localhost:8025.

**Where the build stands and how to resume: [`docs/progress.md`](docs/progress.md). Read it first in a new session. Whenever you stop, pause or hand back work, update it first by following the "Update SOP" section in that file.**

## Conventions (do not break these)

- All API routes under `/api`; web and API share one origin (Vite proxy locally, Caddy/CloudFront in deployed environments). No CORS.
- Money is integer **paise**. Prices are stored GST-inclusive. GST rate in basis points.
- Timestamps are UTC `timestamptz`; display in the user's zone, default Asia/Kolkata.
- UUID primary keys; public URLs use slugs or human numbers (`OA-26-000123`).
- Business logic in `service.py`; routers thin; Celery tasks call services and must be idempotent.
- Errors: `{"error": {"code", "message"}}`. Lists: `{items, total, page, page_size}`.
- Auth: Redis-backed `oa_session` cookie + double-submit CSRF (`oa_csrf` cookie, `X-CSRF-Token` header). Permissions via `Depends(require_permission("code"))`; server enforces every check.
- **Access to course content is decided only by `access.can_view_lesson`.** Enrolments are created or changed only through `enrolment.grant` / `enrolment.revoke`.
- **Access from payments is granted only from a verified, deduplicated webhook**, never from the browser callback. Order, enrolments and invoice number commit in one transaction.
- Every admin mutation writes an audit log; destructive ones require a reason.
- After changing API schemas, run `make api-client` and commit the result (CI checks drift).

## Working agreement

- Scope is the 4-week MVP in `docs/timeline.md`. Features marked deferred in a module guide are out of scope unless the user says otherwise; flag scope creep.
- Build modules in the order in `docs/modules/README.md`; tick the module's "Done when" list before moving on.
- Payments, enrolment, access control and auth need integration tests in the same PR.
- Work on feature branches; commit or push only when asked.
- Record decisions that change the plan in `docs/decisions.md` (date, decision, reason).
