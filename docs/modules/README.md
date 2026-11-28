> **STALE (28 Nov 2026):** this document was written for the earlier Python/FastAPI + React stack, which has been replaced by Next.js + PostgreSQL only (BRD v2.0). Use it for requirements and business rules only. It will be rewritten for Step 2. Current plan: [`docs/frontend-plan.md`](../frontend-plan.md).

# One Academy: Module Implementation Guides

These guides break the whole BRD into buildable modules, grouped by the BRD's release phases (§21). Module numbers stay fixed across phases so references like "module 07" always mean the same guide. Each guide covers:

- **Goal and BRD references:** what the module delivers and which requirement IDs it covers
- **Scope:** what is in this phase and what is deferred
- **Data model:** tables, key columns and constraints
- **API:** endpoints, auth and permissions
- **Backend steps:** numbered, in build order
- **Frontend steps:** numbered, in build order
- **Background jobs:** Celery tasks and schedules
- **Tests:** what must be covered
- **Done when:** acceptance checklist

## Phases at a glance

| Phase | Folder | When | Modules | Outcome |
|---|---|---|---|---|
| **1a · MVP launch** | [`phase-1a-mvp/`](phase-1a-mvp/README.md) | weeks 1–4 | 00–13 | live platform that sells and streams courses |
| **1b · Complete P1** | [`phase-1b-complete-p1/`](phase-1b-complete-p1/README.md) | months 2–3 | 14–20 | every BRD [P1] requirement delivered; manual workarounds retired |
| **2 · Growth** | [`phase-2-growth/`](phase-2-growth/README.md) | months 4–10 | 21–27 | community, instructors, institutions, growth tools, AI tutor, PWA |
| **3 · Scale** | [`phase-3-scale/`](phase-3-scale/README.md) | month 11+ | P3 sections of 24–27 | AI research suite, native apps, languages, SSO/LTI, international |

## Phase 1a · MVP launch (weeks 1–4)

| # | Module | Days | Depends on |
|---|---|---|---|
| 00 | [Foundation](phase-1a-mvp/00-foundation.md) | 1 | none |
| 01 | [Frontend shell](phase-1a-mvp/01-frontend-shell.md) | 1–3, ongoing | 00 |
| 02 | [Identity and access](phase-1a-mvp/02-identity-access.md) | 2 | 00 |
| 03 | [Profile and roadmap](phase-1a-mvp/03-profile-roadmap.md) | 7 | 02, 04 |
| 04 | [Catalogue and public site](phase-1a-mvp/04-catalogue-public-site.md) | 3 | 00, 01 |
| 05 | [Course builder and video](phase-1a-mvp/05-course-builder-video.md) | 4 | 02, 04 |
| 06 | [Learning and progress](phase-1a-mvp/06-learning-progress.md) | 4–5 | 05 |
| 07 | [Commerce and checkout](phase-1a-mvp/07-commerce-checkout.md) | 5–7, 11–12 | 02, 04, 06, 10 |
| 08 | [Assessments and certificates](phase-1a-mvp/08-assessments-certificates.md) | 8 | 06 |
| 09 | [Live sessions](phase-1a-mvp/09-live-sessions.md) | 9 | 02, 04, 10 |
| 10 | [Notifications](phase-1a-mvp/10-notifications.md) | 6, used throughout | 00 |
| 11 | [Admin back office](phase-1a-mvp/11-admin-backoffice.md) | 10, pieces earlier | all above |
| 12 | [Testing and QA](phase-1a-mvp/12-testing-qa.md) | week 3 | all above |
| 13 | [Deployment](phase-1a-mvp/13-deployment.md) | day 1 staging, week 4 production | 00 |

## Phase 1b · Complete P1 (months 2–3)

| # | Module | BRD phase | Target |
|---|---|---|---|
| 14 | [Refunds and credit notes](phase-1b-complete-p1/14-refunds-credit-notes.md) | P1 | month 2 |
| 16 | [Support desk: doubts, tickets, help centre](phase-1b-complete-p1/16-support-desk.md) | P1 | month 2 |
| 18 | [Messaging: WhatsApp, SMS OTP, in-app](phase-1b-complete-p1/18-messaging-channels.md) | P1 | month 2 (start paperwork during 1a) |
| 20 | [Reports and analytics](phase-1b-complete-p1/20-reports-analytics.md) | P1 (P2 parts later) | month 2, P2 parts months 4–6 |
| 15 | [Memberships and subscriptions](phase-1b-complete-p1/15-memberships-subscriptions.md) | P1 | months 2–3 |
| 19 | [Assignments, grading and course tools](phase-1b-complete-p1/19-assignments-grading.md) | P1 | months 2–3 |
| 17 | [Mentoring and work review](phase-1b-complete-p1/17-mentoring-work-review.md) | P1 mentoring, P2 work review | months 2–3, work review months 4–5 |

## Phase 2 · Growth (months 4–10)

| # | Module | BRD phase | Target |
|---|---|---|---|
| 24 | [Growth and marketing](phase-2-growth/24-growth-marketing.md) | P2 (scholarships P3) | months 4–8 |
| 21 | [Community and peer learning](phase-2-growth/21-community.md) | P2 | months 5–7 |
| 22 | [Instructor marketplace and payouts](phase-2-growth/22-instructor-marketplace-payouts.md) | P2 | months 5–7 |
| 25 | [AI tutor and smart features](phase-2-growth/25-ai-tutor-smart-features.md) | P2 (research suite P3) | months 5–8 |
| 26 | [PWA and mobile apps](phase-2-growth/26-pwa-mobile.md) | P2 PWA (native apps P3) | months 5–6 |
| 23 | [Institutions (B2B) and FDP](phase-2-growth/23-institutions-fdp.md) | P2 (SSO, custom courses P3) | months 6–8 |
| 27 | [Platform hardening and scale](phase-2-growth/27-platform-hardening.md) | P2 / P3 | as triggered |

## Phase 3 · Scale (month 11+)

No new guides: P3 work extends Phase 2 modules. See [`phase-3-scale/README.md`](phase-3-scale/README.md) for the list with links to each P3 section.

## Supporting docs

| Doc | Purpose |
|---|---|
| [`/CLAUDE.md`](../../CLAUDE.md) | stack, commands and rules loaded by every Claude Code session |
| [`../software-requirements.md`](../software-requirements.md) | software, accounts and setup for local development |
| [`../timeline.md`](../timeline.md) | the 4-week MVP schedule and post-launch roadmap |
| [`../decisions.md`](../decisions.md) | dated log of decisions that change the plan |
| [`../qa/payment-matrix.md`](../qa/payment-matrix.md) | payment test cases to run and sign off in week 3 |
| [`../runbooks/deploy.md`](../runbooks/deploy.md) | releasing to production |
| [`../runbooks/rollback.md`](../runbooks/rollback.md) | undoing a bad release |
| [`../runbooks/restore.md`](../runbooks/restore.md) | database restore and quarterly drill |
| [`../runbooks/secret-rotation.md`](../runbooks/secret-rotation.md) | rotating each secret safely |
| [`../runbooks/payment-reconciliation.md`](../runbooks/payment-reconciliation.md) | "I paid but have no access", webhook outages, monthly finance check |

## Repository layout

```
one-academy/
├── api/                        FastAPI + Celery (Python 3.12)
│   ├── app/
│   │   ├── main.py             FastAPI app factory, routers, middleware
│   │   ├── worker.py           Celery app + beat schedule
│   │   ├── core/               config, db, security, deps, errors, logging, storage
│   │   ├── modules/
│   │   │   └── <module>/       models.py, schemas.py, service.py, router.py, tasks.py
│   │   └── templates/          email + PDF (Jinja2)
│   ├── alembic/
│   ├── tests/
│   └── pyproject.toml
├── web/                        React + TypeScript (Vite, React Router v7)
│   ├── app/
│   │   ├── routes/             route modules (public, app, admin)
│   │   ├── features/<module>/  components, hooks, queries per module
│   │   ├── components/ui/      shared design-system components
│   │   └── lib/                api client (generated), auth, utils
│   └── react-router.config.ts
├── infra/                      docker-compose, Caddy (staging), Terraform (prod)
├── docs/
└── CLAUDE.md                   working notes for Claude Code sessions
```

## Cross-cutting conventions

Every module follows these. Change them here first if they need to change.

**Identifiers and time**
- Primary keys: UUID (`uuid4`), generated in Python. Public URLs use slugs (courses, bundles, sessions) or human numbers (orders, invoices, certificates).
- All timestamps are `timestamptz`, stored in UTC. Display in the learner's time zone, defaulting to Asia/Kolkata (NFR-16).
- Every table has `created_at` and `updated_at` from a shared mixin.

**Money**
- Store amounts as integer **paise** (`amount_paise`). Never use floats.
- List prices are stored **GST-inclusive** (BR-10 default, pending Q-06). Tax is back-calculated on the invoice.
- GST rate is stored in basis points (`gst_rate_bp = 1800` for 18%).

**API**
- All routes live under `/api`. The frontend and API share one origin: CloudFront and Caddy route `/api/*` to FastAPI, and the Vite dev server proxies it locally. There is no CORS.
- Error shape: `{"error": {"code": "coupon_expired", "message": "This coupon expired on 31 Oct."}}` with a matching HTTP status.
- List endpoints take `?page=1&page_size=20` and return `{"items": [...], "total": n, "page": 1, "page_size": 20}`.
- Request and response bodies are Pydantic schemas. FastAPI's OpenAPI schema generates the TypeScript client (`make api-client`).

**Auth**
- Session cookie `oa_session`: opaque, httpOnly, Secure, SameSite=Lax. Session data lives in Redis.
- CSRF uses the double-submit pattern: an `oa_csrf` cookie (readable by JS) plus an `X-CSRF-Token` header on every POST, PUT, PATCH and DELETE.
- Permissions are string codes such as `course.manage`. Routes declare `Depends(require_permission("course.manage"))`.

**Database access**
- Synchronous SQLAlchemy 2.0 sessions everywhere (API and Celery). One `Session` per request through a dependency.
- Business logic lives in `service.py`. Routers stay thin; tasks call services.
- Use `SELECT ... FOR UPDATE` for counters (invoice numbers, coupon usage, seat capacity).

**Background work**
- Anything slow, external or retryable runs as a Celery task: email, PDFs, webhook side effects, rebuild triggers.
- Tasks must be idempotent: safe to run twice with the same arguments.

**Code quality**
- Python: ruff (lint + format), pytest. TypeScript: eslint, prettier, `tsc --noEmit`, vitest.
- Each module ships with tests for its service layer. Payments, enrolment and access control also need integration tests (NFR-17).

## Definition of done (every module)

- [ ] Migrations created and applied cleanly on a fresh database
- [ ] Endpoints appear in the OpenAPI schema; TypeScript client regenerated
- [ ] Permission checks on every non-public endpoint
- [ ] Service-layer tests pass in CI
- [ ] UI works at 360px width and on desktop
- [ ] Deployed to staging and smoke-tested there
