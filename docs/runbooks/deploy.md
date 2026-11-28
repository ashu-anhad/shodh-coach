> **STALE (28 Nov 2026):** this document was written for the earlier Python/FastAPI + React stack, which has been replaced by Next.js + PostgreSQL only (BRD v2.0). Use it for requirements and business rules only. It will be rewritten for Step 2. Current plan: [`docs/frontend-plan.md`](../frontend-plan.md).

# Runbook: deploy to production

**Use when:** releasing a new version. Normal releases go through CI; the manual steps are for when CI is unavailable.
**Related:** `rollback.md`, module 13.

## Normal release (CI)

1. Confirm `main` is green in CI and staging has run the change for at least a few hours.
2. Check whether the release includes migrations: `git diff <last-tag>..main -- api/alembic/versions`. If it does, check they're backwards-compatible (see the rule below).
3. Tag and push:
   ```bash
   git tag v1.4.0 -m "Release 1.4.0: <summary>"
   git push origin v1.4.0
   ```
4. Watch the `deploy-prod` workflow. It:
   1. runs the test suite
   2. builds and pushes the API image to ECR
   3. runs `alembic upgrade head` as a one-off ECS task and stops if it fails
   4. updates the `api`, `worker` and `beat` services (rolling)
   5. builds the web app, syncs it to S3, saves a copy under `s3://web-releases/<sha>/`, invalidates CloudFront
   6. creates a Sentry release
5. Verify (below).

## Verify after every deploy (5 minutes)

- [ ] `https://<domain>/api/health` returns `{"status": "ok"}`
- [ ] Home page and one course page load; view-source shows the pre-rendered content
- [ ] Log in as a test learner, open the player, a video plays
- [ ] `/admin` dashboard loads
- [ ] Sentry: no new issues tagged with the release in the first 15 minutes
- [ ] ECS console: all services at desired count, no tasks restarting
- [ ] Celery: run the `ping` task from admin tools or check worker logs for heartbeats

## Migration rule

A migration must work with **both** the old and new app version, because old tasks keep running during a rolling deploy.

| Change | Do it as |
|---|---|
| Add column | nullable or with a server default |
| Make column required | release 1: add nullable + backfill; release 2: add `NOT NULL` |
| Rename column | add new, write to both, backfill, switch reads, drop old in a later release |
| Drop column / table | stop using it in release 1; drop in release 2 |
| Large backfill | run as a Celery task or a separate script, not inside the migration |

## Manual deploy (CI unavailable)

Requires AWS CLI access with the deploy role and Docker.

```bash
export AWS_REGION=ap-south-1
ACCOUNT=<account-id>
REPO=$ACCOUNT.dkr.ecr.ap-south-1.amazonaws.com/api
SHA=$(git rev-parse --short HEAD)

aws ecr get-login-password | docker login --username AWS --password-stdin $ACCOUNT.dkr.ecr.ap-south-1.amazonaws.com
docker build -t $REPO:$SHA api/
docker push $REPO:$SHA

# Register new task definition revisions with the new image (api, worker, beat, migrate),
# e.g. by editing the image in the JSON from `aws ecs describe-task-definition` and
# `aws ecs register-task-definition --cli-input-json file://td.json`

# Run migrations
aws ecs run-task --cluster one-academy --launch-type FARGATE \
  --task-definition migrate:<rev> \
  --network-configuration "awsvpcConfiguration={subnets=[<private-subnet-ids>],securityGroups=[<ecs-sg>],assignPublicIp=DISABLED}"
# wait for exit code 0 in the ECS console or logs

# Update services
for svc in api worker beat; do
  aws ecs update-service --cluster one-academy --service $svc --task-definition $svc:<rev>
done

# Web
cd web && npm ci && BUILD_API_URL=https://<domain> npm run build
aws s3 sync build/client s3://<web-bucket> --delete
aws s3 sync build/client s3://<web-releases-bucket>/$SHA/
aws cloudfront create-invalidation --distribution-id <id> --paths "/*"
```

Then run the verification list.

## Content-only rebuild

Publishing a course triggers this automatically (`repository_dispatch: content-changed`). To run it by hand, start the `rebuild-web` workflow from the GitHub Actions tab. It only rebuilds and syncs the web app.
