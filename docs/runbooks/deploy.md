# Runbook: deploy to production

**Use when:** releasing a new version. **Stack:** one Next.js app on Vercel (functions in `sin1`, Singapore) and Supabase PostgreSQL (Singapore, `ap-southeast-1`); keep both in the same region. No other servers.
**Related:** [`rollback.md`](rollback.md), [`restore.md`](restore.md), [`secret-rotation.md`](secret-rotation.md), [`../go-live.md`](../go-live.md).

## How releases flow

- Work happens on `develop`. Every push builds a Vercel **preview** deployment (preview has no production secrets and must not point at the production database).
- Production is the branch set as "Production Branch" in Vercel (Settings, Git; `main` unless changed). Merging `develop` into it deploys production.
- CI (`.github/workflows/ci.yml`) runs on every push: migrations consistent with the schema, lint, typecheck, unit and integration tests, build. Do not merge if CI is red.

## Normal release

1. **CI is green** on `develop`, and the change was tried on a preview or local API mode (`docs/running-locally.md`).
2. **Run the full checks locally** for anything touching payments, access or data: `npm run check`, then `npm run e2e:api` (and `npm run e2e` with a dev server for the demo).
3. **Migrations?** `git diff main..develop -- drizzle/`. If there is a new migration:
   1. Check it follows the migration rule below (old code must keep working with the new schema).
   2. Take an on-demand backup first (Supabase dashboard, Database, Backups) or note the time for point-in-time recovery.
   3. Apply it **before** the code deploys: `npm run db:migrate` with `.env.local` pointing at production (direct connection, `DB_HOST`/`DB_PASSWORD`).
   4. `npm run db:check` (row-level security on every table, no public grants).
4. **Merge** `develop` into the production branch and push. Watch the deployment in Vercel (Deployments).
5. **Check it** (within 5 minutes):
   - `curl https://www.shodhcoach.com/api/health` answers `{"status":"ok","database":"ok",...}`.
   - Open the home page, log in, open a course. In Vercel, Logs: filter `level:error` for the last 15 minutes; there should be none.
   - `npm run db:verify` (read-only data checks) shows no FAIL lines.
   - The scheduler is still running: `npm run db:schedule -- --status` shows recent `succeeded` runs and `reply 200`.
6. If anything is wrong, follow [`rollback.md`](rollback.md) at once; investigate afterwards.

## A new database

1. `npm run db:migrate` and `npm run db:check` (with `.env.local` pointing at it).
2. `npm run db:bootstrap`: role permissions, PhD stages, categories and plans (never `db:seed` on production: it loads demo accounts with a public password).
3. `APP_URL=https://www.shodhcoach.com npm run db:schedule -- --apply`, then `--status`.
4. The first admin signs up on the site, verifies the email, then `npm run db:admin -- <email>`.
5. `npm run db:verify`.

## Migration rule

A migration runs while the previous version is still serving, and a rollback brings old code back onto the new schema. So every migration must work with **both** versions.

| Change | Do it as |
|---|---|
| Add a column | nullable or with a default |
| Make a column required | release 1: add nullable and backfill; release 2: add `NOT NULL` |
| Rename a column | add the new one, write to both, backfill, switch reads, drop the old one in a later release |
| Drop a column or table | stop using it in release 1; drop it in release 2 |
| Large backfill | a separate script run after the deploy, not inside the migration |

Migrations are created with `npm run db:generate` from `src/server/db/schema.ts`; never edit an applied migration.

## Production settings (Vercel, Production environment)

| Variable | Notes |
|---|---|
| `NEXT_PUBLIC_MODE=api` | the real backend (without it the site runs the browser demo) |
| `APP_URL=https://www.shodhcoach.com` | links in emails, Google redirect, scheduler target |
| `DATABASE_URL` | Supabase **transaction pooler** (`aws-0-ap-southeast-1.pooler.supabase.com:6543`, user `postgres.<ref>`); the app sets `max_pipeline: 1`, which this pooler needs |
| `CRON_SECRET` (16+ chars) | random; mark sensitive; the scheduler sends it |
| `SESSION_SECRET` (32+ chars) | reserved (not read by the code yet); set it anyway so it exists when needed |
| `PAYMENT_PROVIDER=razorpay`, `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` | live keys after KYC; without them payments are switched off in production |
| `VIDEO_PROVIDER=mux` and the five `MUX_*` | without them video uploads are off |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | without them Google sign-in says "not available" |
| `EMAIL_PROVIDER=resend`, `EMAIL_API_KEY` | Resend (sending-only key); the domain must be verified in Resend. `EMAIL_FROM` defaults to `ShodhCoach <no-reply@shodhcoach.com>`. Without them production refuses to send |
| `DB_POOL_MAX` | optional, default 3 connections per instance |

Never set `DATABASE_URL=pglite:...` or `PGLITE_SEED` in production (the app refuses to start with the in-memory database there).

## Where to look

- **Errors:** Vercel, Logs. The server writes one JSON line per event: `unexpected_error` (500s, with `requestId` and stack), `service_unavailable` (503s), `slow_request` (over 1 s), `job_retry`, `job_failed`, `reconcile_failed`, `google_callback_failed`, `queued_jobs_failed`. A learner who reports an error can give the request id shown in the browser's network tab (`x-request-id` header).
- **Traffic:** Vercel, Analytics (Web Analytics; page views without cookies or query strings).
- **Uptime:** an external monitor on `/api/health` (see `../go-live.md`).
