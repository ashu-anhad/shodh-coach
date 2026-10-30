# One Academy

A learning and support platform for research scholars (PhD, M.Phil and early-career researchers) in India. It organises learning around the PhD journey, from choosing a topic to the viva. It combines instructor-led courses, bundles, live sessions and human support, and positions itself as the ethical, skill-building alternative to "PhD assistance" services.

- **Requirements:** [`docs/brd.txt`](docs/brd.txt) (BRD v1.0, 29 Oct 2026)
- **Status:** [Module 00](docs/modules/phase-1a-mvp/00-foundation.md) (foundation) built; later modules follow [`docs/modules/README.md`](docs/modules/README.md)
- **Launch target:** 4 weeks from the start of build (see [timeline](docs/timeline.md))

## Architecture

![Architecture](docs/architecture.svg)

- Browsers load a pre-built **React** app from S3 and CloudFront, then call the **FastAPI** backend under `/api` on the same domain.
- The API stores data in **PostgreSQL** and **Redis**, and queues slow or retryable work (email, PDFs, webhooks, reminders) for **Celery** workers.
- Video, card payments and Google sign-in go straight from the browser to **Mux**, **Razorpay** and **Google**. The API issues signed tokens and receives signed webhooks.

Full plan with diagrams, stack decisions and the payment flow: [`docs/one-academy-plan.html`](docs/one-academy-plan.html) (open in a browser).

## Tech stack

| Layer | Choice |
|---|---|
| Frontend | React + TypeScript, Vite, React Router v7 (pre-rendered public pages), TanStack Query, Tailwind CSS |
| Backend | Python 3.12, FastAPI, Pydantic v2, SQLAlchemy 2.0 (sync), Alembic |
| Background jobs | Celery + Celery beat on Redis |
| Data | PostgreSQL 16, Redis 7, S3 + CloudFront |
| Integrations | Mux (video), Razorpay (payments), Amazon SES (email), Google OAuth, Zoom (links) |
| Infrastructure | AWS ap-south-1: ECS Fargate, RDS, ElastiCache, CloudFront, WAF, Terraform; staging on one EC2 with Docker Compose |
| Monitoring | Sentry, structlog to CloudWatch, uptime monitor |

## Repository layout

```
one-academy/
├── api/            FastAPI app, Celery worker, Alembic migrations, tests
├── web/            React app (public site, learner app, admin)
├── infra/          docker-compose (local, staging), Terraform (production)
├── docs/
│   ├── brd.txt                 business requirements
│   ├── software-requirements.md  local dev setup
│   ├── timeline.md             schedule and roadmap
│   ├── decisions.md            decision log
│   ├── one-academy-plan.html   visual plan
│   ├── architecture.svg        architecture diagram
│   ├── modules/
│   │   ├── phase-1a-mvp/           00–13  launch (weeks 1–4)
│   │   ├── phase-1b-complete-p1/   14–20  rest of P1 (months 2–3)
│   │   ├── phase-2-growth/         21–27  growth (months 4–10)
│   │   └── phase-3-scale/          P3 index (month 11+)
│   ├── qa/                     payment test matrix
│   └── runbooks/               deploy, rollback, restore, secrets, reconciliation
├── README.md
└── CLAUDE.md       rules and context for Claude Code sessions
```

`api/`, `web/` and `infra/` are created in Module 00.

## Getting started

Requirements: Docker, Python 3.12 with [uv](https://docs.astral.sh/uv/), Node.js LTS, Pango and cloudflared. Full list, install commands, accounts and troubleshooting: [`docs/software-requirements.md`](docs/software-requirements.md).

```bash
make install
cp api/.env.example api/.env
make dev
```

`make dev` starts Postgres, Redis, Mailpit and MinIO in Docker, applies migrations, then runs the API, Celery worker, beat and the web dev server with reload (Ctrl-C stops them all). Fill in `api/.env` only for the integrations you need; the defaults work locally. Run `make seed` once later modules add seed data.

| URL | What |
|---|---|
| http://localhost:5173 | web app |
| http://localhost:8000/docs | API docs (OpenAPI) |
| http://localhost:8025 | Mailpit (all local email) |
| http://localhost:9001 | MinIO console (local S3; `minioadmin` / `minioadmin`) |

To start the database, backend and frontend separately (one per terminal), verify each, and troubleshoot: [`docs/running-locally.md`](docs/running-locally.md).

Other commands: `make test`, `make lint`, `make migration name=...`, `make api-client`. Payments use the mock provider locally (`PAYMENT_PROVIDER=mock`). Staging server setup: [`infra/staging/README.md`](infra/staging/README.md).

## Documentation

| Doc | Purpose |
|---|---|
| [`docs/brd.txt`](docs/brd.txt) | business requirements document (source of all requirement IDs) |
| [`docs/software-requirements.md`](docs/software-requirements.md) | software, accounts and setup needed for local development |
| [`docs/running-locally.md`](docs/running-locally.md) | start the DB, backend and frontend locally, verify each, and troubleshoot |
| [`docs/progress.md`](docs/progress.md) | build status per module and exactly how to resume the current one |
| [`docs/timeline.md`](docs/timeline.md) | 4-week MVP schedule, what's manual at launch, post-launch roadmap, prerequisites, open decisions |
| [`docs/modules/README.md`](docs/modules/README.md) | index of 28 module guides grouped by phase, plus shared conventions |
| [`docs/modules/phase-1a-mvp/`](docs/modules/phase-1a-mvp/README.md) | Phase 1a, MVP launch (weeks 1–4): modules 00–13 |
| [`docs/modules/phase-1b-complete-p1/`](docs/modules/phase-1b-complete-p1/README.md) | Phase 1b, rest of P1 (months 2–3): modules 14–20 |
| [`docs/modules/phase-2-growth/`](docs/modules/phase-2-growth/README.md) | Phase 2, growth (months 4–10): modules 21–27 |
| [`docs/modules/phase-3-scale/`](docs/modules/phase-3-scale/README.md) | Phase 3, scale (month 11+): index of P3 sections inside Phase 2 modules |
| [`docs/decisions.md`](docs/decisions.md) | dated log of decisions that change the plan |
| [`docs/one-academy-plan.html`](docs/one-academy-plan.html) | visual plan: architecture, payment flow, site map, modules, build plan |
| [`docs/architecture.svg`](docs/architecture.svg) | architecture diagram on its own |
| [`docs/qa/payment-matrix.md`](docs/qa/payment-matrix.md) | payment test cases and sign-off |
| [`docs/runbooks/`](docs/runbooks/) | deploy, rollback, restore, secret rotation, payment reconciliation |
| [`CLAUDE.md`](CLAUDE.md) | conventions and working agreement for Claude Code |

## Roadmap

| Phase | When | Highlights |
|---|---|---|
| MVP launch | weeks 1–4 | public site, login, onboarding and roadmap, courses and bundles, secure video, quizzes, certificates, checkout with GST invoices, live sessions, admin |
| Rest of P1 | months 2–3 | refunds, memberships, doubts and tickets, mentoring, WhatsApp/SMS/OTP, assignments, reports |
| P2 growth | months 4–10 | community, external instructors and payouts, institutions and FDP, growth tools, AI tutor, PWA |
| P3 scale | month 11+ | AI research assistant, native apps, regional languages, SSO/LTI, international payments |

## Principles

- **Academic integrity:** the platform teaches, guides and reviews. It never writes theses, papers, synopses or analyses for scholars (BRD §13). This applies to AI features too.
- **Money and access are never guessed:** access comes only from verified payments or admin actions, every admin change is audited, and payment, enrolment and access code ships with integration tests.
- **Personal data stays in India** (AWS Mumbai), with consent records and DPDP Act rights built in.
