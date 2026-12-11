# Runbook: restore the database

**Use when:** data is lost or damaged, or for the quarterly restore drill. **Targets (BRD NFR-07, NFR-08):** daily backups kept 30 days, point-in-time recovery, a copy in a separate location, RPO 24 hours or better, RTO 4 hours or better.
**Related:** [`rollback.md`](rollback.md), [`payment-reconciliation.md`](payment-reconciliation.md).

## What exists

| Backup | Where | Notes |
|---|---|---|
| Supabase daily backups | Supabase (Mumbai) | Pro plan: 7 days. Team plan: 14 days. More retention needs the PITR add-on or our own copies. |
| Supabase point-in-time recovery (add-on) | Supabase | restore to any second in the retention window; this is what meets RPO well under 24 h |
| Our own daily dump (to set up) | a separate location, for example an encrypted cloud bucket in another region | `pg_dump` of the direct connection, kept 30 days; covers "backups stored in a separate location" and 30-day retention |

Uploaded files (assignments, attachments, resources, lesson PDFs) are stored **in PostgreSQL**, so a database restore includes them. Videos are Unlisted YouTube videos (only their ids are in the database), so a restore does not touch them.

**Founder decision needed:** the plan (Pro or Team), the PITR add-on, and where our own dump goes. Until these exist the targets above are not met (see `../go-live.md`).

## Option A: point-in-time restore (most incidents)

1. **Stop further damage:** roll back the app if a bug caused it ([`rollback.md`](rollback.md)). If needed, switch on maintenance mode in Admin, Settings.
2. **Pick the restore time** (UTC): just before the damage. Use the audit log (`/admin/audit-log`), Vercel Logs and the `orders`/`jobs` timestamps.
3. **Restore.** Supabase restores in place (the project is replaced by its state at that time). Before you do it:
   - record what was written after the restore time and must be kept: payments (Razorpay dashboard), new sign-ups, support tickets (Admin lists, CSV export);
   - take an on-demand backup of the current (damaged) state.
   Then Supabase dashboard, Database, Backups, Point in time, choose the time, confirm. Expect downtime while it runs.
4. **Check:** `npm run db:check` (security setup intact) and `npm run db:verify` (data checks).
5. **Reconcile payments** captured after the restore time: [`payment-reconciliation.md`](payment-reconciliation.md) section B (Razorpay is the source of truth).
6. Switch maintenance mode off, check `/api/health`, write the incident note.

## Option B: restore our own dump into a new project

For a region or account problem, or to inspect old data without touching production.

1. Create a new Supabase project (Mumbai), or use a scratch PostgreSQL.
2. `psql "<new direct url>" -f shodhcoach-YYYY-MM-DD.sql` (or `pg_restore` for a custom-format dump).
3. `npm run db:check` and `npm run db:verify` against it (point `.env.local` at it temporarily).
4. To make it production: set `DATABASE_URL` in Vercel to the new project's pooler, redeploy, run `npm run db:schedule -- --apply` against the new database, update the Razorpay webhook if the domain changed.

## Restore drill (every 3 months, and once before go-live)

The drill proves the backups work and measures how long a restore takes. Never drill on production: restore a backup into a **new** project.

1. Note the start time.
2. Restore yesterday's backup (or our latest dump) into a new project (Supabase: "Restore to a new project" where the plan offers it, otherwise Option B).
3. Run `npm run db:check` and `npm run db:verify` against it. Compare row counts of `users`, `orders`, `enrolments` with production (`select count(*)`): they should match up to the backup time.
4. Open the app against it locally (`DATABASE_URL=<restored pooler url> NEXT_PUBLIC_MODE=api npm run dev`), log in as a staff account, open an order and an invoice PDF.
5. Note the end time. Record below: date, who, backup used, minutes taken (must be under 240), problems found. Delete the scratch project.

| Date | Who | Backup used | Minutes | Result |
|---|---|---|---|---|
| | | | | (not yet run: needs the founder's Supabase plan decision) |
