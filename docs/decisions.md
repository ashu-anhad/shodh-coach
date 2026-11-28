# Decisions log

Record every decision that changes the plan: date, decision, reason, and who decided. Newest at the top.

| Date | Decision | Reason | Status |
|---|---|---|---|
| 2026-11-28 | **Step 1 = the full frontend with no backend**, in Next.js, as a working prototype on sample data saved in the browser. The backend (API routes + PostgreSQL) is Step 2. Services are the seam: they become API calls later | Founder wants to see and test every journey before any backend exists | Agreed |
| 2026-11-28 | Frontend scope: **P1 screens for every portal** (public, auth, learner, instructor studio, admin). P2 and P3 screens (community, institution portal, AI tutor, blog, affiliates) later | Keeps Step 1 finishable on a Pro plan | Agreed |
| 2026-11-28 | Old Python/FastAPI and React/Vite code (`api/`, `web/`) **removed with no tag**; it stays in git history (`b885c74`, `57398f1`) | Founder: "just remove it" | Agreed |
| 2026-11-28 | Prototype has **no i18n layer** (strings inline in English) and keeps **one app at the repo root** (no `web/` folder) | Faster to build 75+ screens; one app by design (BRD Section 22). Add i18n when Hindi is scheduled | Agreed |
| 2026-11-28 | Browser smoke test (`e2e/smoke.mjs`, puppeteer-core with the installed Chrome) is part of the repo and run before finishing each round | Real click-through coverage, resumable across sessions | Agreed |
| 2026-11-28 | Stack changed to **Next.js (UI + API in one app) + PostgreSQL only**. No Redis, queue, worker or object store: sessions, rate limits, jobs and files live in Postgres (files capped at 25 MB). Mux, Razorpay, email and Google sign-in stay as third-party services. Supersedes the Python/FastAPI, React/Vite, Redis, Celery and S3 decisions. BRD v2.0 (`docs/brd-v2.txt`) written; functional requirements unchanged | Simplicity: one app and one database, fewer moving parts | Agreed (direction). Deviations in BRD v2.0 Section 27 (no malware scan, 25 MB files) **pending founder acknowledgement** |
| 2026-10-30 | Foreman retired: `tools/` and `docs/agent/` removed. Modules are built in interactive Claude Code sessions instead | Founder prefers not to build with an unattended agent | Agreed (supersedes the two Foreman rows below) |
| 2026-10-30 | Foreman (Claude Agent SDK) builds modules unattended per `docs/agent/foreman-sop.md`: Builder → gates → read-only Reviewer → merge to `develop`; founder approves each phase via Telegram | Progress continues while the founder is away, with guardrails, budgets and approval gates | Agreed |
| 2026-10-30 | Foreman authenticates with the founder's Claude Pro/Max subscription (`auth: subscription`), never an API key; pauses on plan usage limits | No separate per-token bill | Agreed |
| 2026-10-30 | Razorpay integrated last: checkout built against a `PaymentProvider` interface with a mock provider in weeks 1–2; Razorpay test mode at the start of week 3; live keys in week 4 after KYC | KYC has the longest lead time; keeps payment code tested before production week | Agreed |
| 2026-10-30 | 4-week MVP: 2 weeks development, 1 week testing/debugging/enhancements, 1 week hosting/deployment; narrow "sell and stream courses" scope | Fast launch by founder + Claude Code; full [P1] estimated at ~6 months with 4 engineers | Agreed |
| 2026-10-30 | Synchronous SQLAlchemy everywhere (API and Celery) | Celery tasks are synchronous; one shared service layer avoids async/sync mixing; thread pool is ample at 500 concurrent users | Agreed |
| 2026-10-30 | Backend: FastAPI (not Django) | Team knows FastAPI well; auth, roles, audit log and admin APIs built in-house in weeks 1–2 | Agreed |
| 2026-10-30 | Frontend: React + Vite with React Router v7 pre-rendering public pages (not Next.js) | Founder preference; pre-rendering keeps SEO for public pages; revisit server rendering if the catalogue/blog grows large | Agreed |
| 2026-10-30 | Hosting all on AWS ap-south-1; staging on one EC2 with Docker Compose; production on ECS Fargate + RDS + ElastiCache via Terraform | Personal data in India; staging fast to set up; production repeatable | Agreed |
| 2026-10-30 | Local file storage: **MinIO in Docker** (S3-compatible) for local development; real S3 on staging and production | No AWS account needed locally, works offline; staging catches any S3 differences | Agreed |
| 2026-10-30 | Production RDS single-AZ with point-in-time recovery at launch | Meets RPO 24 h / RTO 4 h at roughly half the cost of Multi-AZ | **Pending founder decision** |
| 2026-10-30 | Prices stored GST-inclusive in paise; SAC 999293 at 18% | BR-10 default | **Pending CA confirmation (Q-06)** |
