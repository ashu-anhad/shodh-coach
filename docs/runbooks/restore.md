> **STALE (28 Nov 2026):** this document was written for the earlier Python/FastAPI + React stack, which has been replaced by Next.js + PostgreSQL only (BRD v2.0). Use it for requirements and business rules only. It will be rewritten for Step 2. Current plan: [`docs/frontend-plan.md`](../frontend-plan.md).

# Runbook: restore the database

**Use when:** data was lost or corrupted (bad migration, bad script, accidental delete), or for the restore drill (go-live checklist, then every 3 months).
**Targets:** lose at most 24 hours of data (RPO), service back within 4 hours (RTO) (NFR-08). With point-in-time recovery the real data loss is usually minutes.

## What exists

| Backup | Where | Retention |
|---|---|---|
| RDS automated backups + transaction logs (point-in-time restore) | ap-south-1 | 14 days |
| Daily snapshot copy | ap-southeast-1 | 30 days |
| S3 `private` bucket object versions | ap-south-1 | per lifecycle rule |

## Option A: point-in-time restore (most incidents)

1. **Pick the restore time:** a moment just before the damage, in UTC. Use logs, Sentry or the audit log to find it.
2. **Restore to a new instance** (the original is untouched):
   ```bash
   export AWS_REGION=ap-south-1
   aws rds restore-db-instance-to-point-in-time \
     --source-db-instance-identifier one-academy-prod \
     --target-db-instance-identifier one-academy-restore-$(date +%Y%m%d%H%M) \
     --restore-time 2026-11-20T08:15:00Z \
     --db-instance-class db.t4g.medium \
     --db-subnet-group-name <subnet-group> \
     --vpc-security-group-ids <rds-sg> \
     --no-publicly-accessible
   aws rds wait db-instance-available --db-instance-identifier <target-id>
   ```
3. **Check the restored data:** run a one-off ECS task (any API image) with `DATABASE_URL` pointing at the restored instance and inspect with `psql`:
   - row counts for `orders`, `enrolments`, `users` against expectations
   - the damaged rows look right
4. **Choose one:**
   - **Repair:** copy the affected rows from the restored instance into production (`pg_dump --data-only -t <table> --where ...` or targeted `INSERT ... SELECT` via `dblink`). Best when the damage is limited and production has newer valid data.
   - **Switch over:** put the site in maintenance mode, scale `worker` and `beat` to 0, update the `DATABASE_URL` secret to the restored instance, redeploy `api`, `worker` and `beat`, then turn maintenance mode off. Orders paid between the restore time and the switch-over must be recovered by reconciliation (step 5).
5. **Recover payments made after the restore point:** run reconciliation for that window (`payment-reconciliation.md`). Razorpay remains the source of truth for captured payments.
6. **Clean up:** after a week of stability, delete the instance you're no longer using (take a final snapshot first).

## Option B: from the cross-region snapshot (region outage or local backups unusable)

1. `aws rds describe-db-snapshots --region ap-southeast-1 --db-instance-identifier one-academy-prod` and pick the latest.
2. Copy it back to ap-south-1 (`aws rds copy-db-snapshot`) or restore in ap-southeast-1 if ap-south-1 is down. The latter also needs the app stack in that region, which isn't pre-built at MVP: expect several hours.
3. `aws rds restore-db-instance-from-db-snapshot ...`, then continue from Option A step 3.

## Restore drill checklist (every 3 months)

- [ ] Option A restore to a temporary instance from 1 hour ago
- [ ] Temporary API task reads orders and enrolments correctly
- [ ] Time from start to verified: ______ (must be under 4 h)
- [ ] Temporary instance deleted
- [ ] Notes and any fixes to this runbook committed
