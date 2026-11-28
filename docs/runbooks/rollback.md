> **STALE (28 Nov 2026):** this document was written for the earlier Python/FastAPI + React stack, which has been replaced by Next.js + PostgreSQL only (BRD v2.0). Use it for requirements and business rules only. It will be rewritten for Step 2. Current plan: [`docs/frontend-plan.md`](../frontend-plan.md).

# Runbook: roll back a release

**Use when:** a deploy causes errors, broken journeys or a spike in Sentry issues, and a quick fix isn't available.
**Decide within 15 minutes of noticing:** if the fix isn't obvious, roll back first and investigate after.

## 1. Roll back the API, worker and beat

Find the previous task definition revision for each service (the one that was running before the deploy):

```bash
export AWS_REGION=ap-south-1
aws ecs describe-services --cluster one-academy --services api \
  --query "services[0].deployments[*].[status,taskDefinition]"
aws ecs list-task-definitions --family-prefix api --sort DESC --max-items 5
```

Point each service back at it:

```bash
aws ecs update-service --cluster one-academy --service api    --task-definition api:<previous-rev>
aws ecs update-service --cluster one-academy --service worker --task-definition worker:<previous-rev>
aws ecs update-service --cluster one-academy --service beat   --task-definition beat:<previous-rev>
```

Wait until each service shows one `PRIMARY` deployment and running count equals desired.

## 2. Roll back the web app

Every release keeps a copy at `s3://<web-releases-bucket>/<sha>/`.

```bash
aws s3 ls s3://<web-releases-bucket>/                 # find the previous sha
aws s3 sync s3://<web-releases-bucket>/<previous-sha>/ s3://<web-bucket> --delete
aws cloudfront create-invalidation --distribution-id <id> --paths "/*"
```

## 3. Database

**Never run `alembic downgrade` in production.** Migrations are backwards-compatible by rule (see `deploy.md`), so the previous app version works on the new schema.

If a migration itself damaged data:
1. Stop writes that make it worse: scale `worker` and `beat` to 0, and put the site in maintenance mode if needed (`MAINTENANCE_MODE=true` env var, then redeploy the api service).
2. Follow `restore.md` to restore to a point in time just before the migration, into a **new** instance.
3. Compare and repair, or switch over to the restored instance.

## 4. After rolling back

- [ ] Run the verification list from `deploy.md`
- [ ] Check payments: `/admin/orders` filtered to the incident window. For any order stuck in `pending` with a captured payment, click **Reconcile now** (or see `payment-reconciliation.md`)
- [ ] Check the Celery backlog drains
- [ ] Write a short incident note in `docs/incidents/<date>.md`: what broke, impact, timeline, fix, follow-ups
- [ ] Fix forward on a branch with a regression test, then release normally
