# ShodhCoach

Learning and support platform for PhD scholars (India). Requirements: `docs/brd-v2.txt` (BRD v2.0, stack Next.js + PostgreSQL; `docs/brd.txt` is the superseded v1.0).

**Where the build stands and how to resume: [`docs/progress.md`](docs/progress.md). Read it first in a new session. Whenever you stop, pause or hand back work, update it first by following the "Update SOP" section in that file.**

**Launch:** [`docs/go-live.md`](docs/go-live.md) (checklist) and [`docs/runbooks/`](docs/runbooks/) (deploy, rollback, restore, payments, secrets, load test).

**What we are building now: Step 1, the full frontend with no backend. Plan, architecture, conventions and the screen inventory by round: [`docs/frontend-plan.md`](docs/frontend-plan.md).**

## Stack

- One **Next.js 16** app (App Router) with React 19, TypeScript and Tailwind CSS 4, at the repo root. `src/` holds everything.
- **No backend yet.** The app runs on sample data kept in the browser (`src/lib/store.ts`), changed only through services (`src/lib/services/`). Step 2 replaces services with API routes backed by PostgreSQL (Drizzle). Do not add Redis, queues, workers or object storage: the BRD decided on Next.js + PostgreSQL only.
- Forms: react-hook-form + zod. Tests: vitest (unit) and a puppeteer-core browser smoke test (`e2e/smoke.mjs`).
- Third-party services stay external when the backend arrives: Mux (video), Razorpay (payments, behind a provider interface), an email provider, Google sign-in.

## Commands

| Command | Does |
|---|---|
| `npm run dev` | start the app at http://localhost:3000 |
| `npm run check` | lint + typecheck + unit tests + production build (what CI runs) |
| `npm run lint` / `typecheck` / `test` | one check at a time |
| `npm run e2e` | browser smoke test against a running dev server (needs Chrome) |
| `npm run e2e:api` | browser test of API mode: starts its own server with an in-memory PostgreSQL (needs Chrome) |
| `npm run db:generate` | create a new migration from changes to `src/server/db/schema.ts` |
| `npm run db:seed` | load the sample data into the database in `.env.local` (`-- --reset` wipes it first; development only) |
| `npm run db:migrate` / `db:check` | apply migrations to the database in `.env.local` / check the connection and security setup |
| `npm run db:bootstrap` | load role permissions, stages, categories and plans into a new database (no demo data; safe to rerun) |
| `npm run db:seed-courses -- "Name" email` | publish the 7 master courses (one per PhD stage) taught by that instructor; skips courses already there; `--courses=c00` publishes other prototype courses by id (c00 is the free "PhD Roadmap in 60 Minutes") |
| `npm run db:verify` | read-only data checks (money, numbering, seats, jobs, scheduler) on the database in `.env.local` |
| `npm run db:schedule` | plan, `-- --apply`, `-- --status` or `-- --remove` the pg_cron job that calls `/api/jobs/run` every minute |
| `npm run db:admin -- <email>` | make an existing, verified account a super admin (the first admin on a new database) |
| `npm run e2e:audit` | browser audit of CSP violations and WCAG 2.1 AA (axe) on 29 pages; set `BASE` to a running server |
| `npm run load-test -- --url <server>` | load test (see `docs/runbooks/load-test.md`); never against production |

## Running the backend

Demo mode (default) uses sample data in the browser. API mode (`NEXT_PUBLIC_MODE=api`) calls the real backend under `src/app/api`, code in `src/server`. For local work without Supabase set `DATABASE_URL=pglite://memory` (in-memory PostgreSQL with the real migrations). Tests: unit and integration tests run on the same in-memory database. Run the full browser suites only at the end of backend phase B8.

## Conventions (do not break these)

- Read data with `useAppState(selector)`; selectors return existing references, never new arrays or objects. Derive lists with `useMemo`.
- **Change data only in `src/lib/services/`.** Services are async with fake latency so they can become API calls later.
- Pages are client components with `<PageTitle>`. Guards: `(app)` needs login and onboarding; `studio` needs `canUseStudio`; `admin` needs `isStaff`.
- Money is integer **paise**, prices are GST-inclusive, dates are UTC ISO strings shown in IST.
- Accessibility is a requirement: keyboard focus, 44px tap targets, labels on every field, works at 360px.
- Bump `SEED_VERSION` (`src/data/seed.ts`) when seed data changes in a way that should reset saved browser data.
- Next.js generates `AGENTS.md` (framework notes). This version has breaking changes from older Next.js; check `node_modules/next/dist/docs/` when an API behaves unexpectedly.

## Working agreement

- Scope is P1 screens for every portal (see `docs/frontend-plan.md`). P2 and P3 screens are out of scope unless the user says otherwise; flag scope creep.
- Build in the rounds listed in the plan; tick items there as they ship, and run `npm run check` and `npm run e2e` before finishing a round.
- Work on feature branches; commit or push only when asked.
- Record decisions that change the plan in `docs/decisions.md` (date, decision, reason).
