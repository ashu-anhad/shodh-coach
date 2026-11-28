# Runbook: roll back a release

**Use when:** a production deployment breaks something (errors in Vercel Logs, `/api/health` failing, a core journey broken).
**Related:** [`deploy.md`](deploy.md), [`restore.md`](restore.md).

## 1. Roll back the app (2 minutes)

1. Vercel, Deployments: find the last good production deployment, open its menu, **Instant Rollback** (or "Promote to Production").
2. Check `https://www.shodhcoach.com/api/health` and the broken journey.
3. Note that the production branch still holds the bad commit: the next merge would deploy it again. Revert it on `develop` (`git revert <sha>`), let CI pass, and merge as a normal release.

## 2. Database

Migrations follow the rule in `deploy.md` (they work with the old and new code), so **the app rollback alone is normally enough**: leave the schema as it is.

- Do **not** hand-edit or "down-migrate" production. If a migration itself is wrong, write a new forward migration that fixes it and release it normally.
- If data was damaged (a bad backfill, a bug that wrote wrong values), stop the damage first (roll back the app), then decide between a targeted fix script and a point-in-time restore ([`restore.md`](restore.md)). A restore loses everything written after the chosen time, including payments, so it is the last resort; reconcile payments afterwards.

## 3. Jobs

Jobs are safe to repeat. After a rollback, check `npm run db:schedule -- --status` (scheduler calls answered 200) and `npm run db:verify` (no failed jobs). A job that failed because of the bad release can be retried by setting it back to `queued` in the `jobs` table (note it in the incident record).

## 4. Afterwards

- Write a short incident note: what broke, when, who was affected, what was rolled back, follow-ups.
- If learners were affected (payments, access), use [`payment-reconciliation.md`](payment-reconciliation.md) and tell them.
- Add a test that would have caught it.
