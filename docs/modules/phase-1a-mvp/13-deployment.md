# 13 · Deployment

**When:** a bare staging server on day 1 (module 00), production in week 4
**Goal:** a production environment on AWS Mumbai (ap-south-1) that is repeatable (Terraform), deploys from CI, is backed up and monitored, and passes a go-live checklist.
**BRD:** NFR-04 to -08, -17, -18; SEC-01, -07, -08, -11, -12; LEG-01 (data in India region)

## Production architecture

| Component | AWS service | MVP sizing | Notes |
|---|---|---|---|
| Web app (static) | S3 bucket `web` + CloudFront | n/a | Origin Access Control; SPA fallback to `index.html` for non-pre-rendered routes |
| API | ECS Fargate service `api` behind an Application Load Balancer | 2 tasks × 0.5 vCPU / 1 GB, auto-scale 2–6 on CPU 60% | Uvicorn with `--proxy-headers`, 2 workers per task |
| Workers | ECS Fargate service `worker` | 1 task × 1 vCPU / 2 GB (WeasyPrint) | `celery worker -c 4` |
| Scheduler | ECS Fargate service `beat` | exactly 1 task × 0.25 vCPU | never scale above 1 |
| Malware scan | ClamAV sidecar in the worker task | | |
| Database | RDS PostgreSQL 16 | `db.t4g.medium`, 50 GB gp3, **single-AZ at launch** with PITR (7–30 days) and daily snapshots copied to another region | meets RPO 24 h / RTO 4 h (NFR-08); move to Multi-AZ when revenue justifies (decision pending) |
| Cache / broker | ElastiCache Redis 7 | `cache.t4g.small`, 1 node | persistence not required |
| File storage | S3 bucket `private` (uploads, invoices, certificates) | | SSE-S3 encryption, block public access, versioning on |
| CDN routing | CloudFront: default → S3 `web`; `/api/*` → ALB (no caching, forward cookies and all headers); `/media/public/*` → S3 `private` public prefix | | one origin for the browser, so no CORS |
| TLS | ACM certificate in **us-east-1** for CloudFront; ACM in ap-south-1 for the ALB | | |
| DNS | Route 53 hosted zone | | apex + `www` redirect |
| Secrets | AWS Secrets Manager, injected into ECS tasks as env vars | | SEC-07 |
| Images | ECR repository `api` | | lifecycle: keep last 20 |
| Logs and metrics | CloudWatch Logs (30-day retention), Container Insights | | |
| Edge protection | AWS WAF on CloudFront: AWS managed common rules + rate-based rule on `/api/auth/*` | | |
| Email | SES (domain verified, production access) | | module 10 |

The network is a VPC with 2 public subnets (ALB, NAT gateway) and 2 private subnets (ECS tasks, RDS, Redis). RDS and Redis only accept traffic from the ECS security group. ECS tasks reach the internet (Mux, Razorpay, Google) through one NAT gateway.

## Terraform layout (`infra/terraform/`)

```
infra/terraform/
├── modules/
│   ├── network/       VPC, subnets, NAT, security groups
│   ├── database/      RDS, parameter group, snapshot copy
│   ├── cache/         ElastiCache
│   ├── storage/       S3 buckets, policies, lifecycle
│   ├── ecs/           cluster, task definitions, services, autoscaling, IAM roles
│   ├── edge/          ALB, CloudFront, ACM, WAF, Route 53 records
│   └── observability/ log groups, alarms, SNS alert topic
└── envs/
    └── prod/          main.tf, variables, backend (S3 state + DynamoDB lock)
```

## Week 4 plan

| Day | Work |
|---|---|
| 16 | Terraform: network, database, cache, storage, ECR. Create Secrets Manager entries. Restore nothing: production starts empty |
| 17 | Terraform: ECS services, ALB, CloudFront, ACM, WAF, DNS. First deploy through CI. Run migrations and seed (roles, stages, business settings, first super admin) |
| 18 | Switch integrations to production: Razorpay **live** keys and live webhook (after KYC), Mux production environment and webhook, Google OAuth production redirect URI, SES production. Smoke-test every journey with real small payments (and refund them) |
| 19 | Upload content: courses, videos, bundles, legal pages, testimonials. Rebuild the site. Set up monitoring alerts and uptime checks. Run a restore drill |
| 20 | Soft launch to Phase 0 learners and a small group; watch logs and Sentry; fix environment issues; public launch when stable |

## CI/CD (`.github/workflows/deploy-prod.yml`)

Triggered by a git tag `v*` (deliberate releases) or manually.
1. Run the full CI suite.
2. Build the API image and push to ECR with tags `sha` and the version tag.
3. **Migrations:** run a one-off ECS task with the new image running `alembic upgrade head`. Stop the deploy if it fails.
4. Update the `api`, `worker` and `beat` services to the new task definition. Rolling deploy with a minimum of 100% healthy for `api`. The health check is `/api/health`.
5. Build the web app with `BUILD_API_URL=https://<domain>` (for pre-render data), `aws s3 sync build/client s3://web --delete` with long cache headers on hashed assets and `no-cache` on HTML, then invalidate CloudFront `/*` (or only HTML paths).
6. Post a Sentry release with the commit SHA.

The **content rebuild** workflow (triggered by `repository_dispatch: content-changed` from module 04) runs only step 5.

Use GitHub OIDC to assume a deploy IAM role. Store no long-lived AWS keys in GitHub.

**Migration rule:** migrations must be backwards-compatible with the previous app version (add columns as nullable first, backfill, then enforce later). Then a rolling deploy never breaks running tasks.

## Rollback

- **App:** redeploy the previous task definition revision (`aws ecs update-service --task-definition api:<n-1>`), and re-sync the previous web build (keep the last 5 builds in `s3://web-releases/<sha>/`).
- **Database:** never roll back migrations in production. Fix forward. For data loss, restore with PITR to a new instance and switch the connection string.

## Monitoring and alerts (NFR-06, NFR-18)

| Signal | Tool | Alert when |
|---|---|---|
| Uptime of `/` and `/api/health` | external uptime monitor (1-min checks from India) | down 2 checks in a row |
| Errors | Sentry (API, worker, web) | new issue in payments, auth or enrolment; error-rate spike |
| API 5xx and latency | CloudWatch ALB metrics | 5xx > 1% for 5 min; p95 > 1 s for 10 min |
| ECS | CloudWatch | task restarts, CPU > 80% for 10 min |
| RDS | CloudWatch | CPU > 80%, free storage < 20%, connections > 80% |
| Celery | queue length metric (custom, from Redis) | backlog > 200 for 10 min; beat heartbeat missing 10 min |
| Payments | app alert (`admin.alert` email) | amount mismatch, reconciliation finds unfulfilled captures, webhook signature failures spike |

Send alerts to an SNS topic that emails you (and later Slack or WhatsApp).

## Backups and restore drill (NFR-07, NFR-08)

- RDS automated backups with PITR, retention 14 days to start. A daily snapshot is copied to another region (ap-southeast-1) and retained 30 days.
- S3 `private` has versioning on. A lifecycle rule moves old invoice versions to Glacier after 90 days. Invoices must be retained for the GST record period: confirm the duration with the CA.
- **Drill on day 19:** restore the latest snapshot to a temporary instance, point a temporary API task at it, verify that orders and enrolments read correctly, record the time taken (must be under 4 h), then delete the instance. Write the steps in `docs/runbooks/restore.md`.

## Common environment issues to check on day 17–18

- **Wrong scheme behind the proxy:** Uvicorn needs `--proxy-headers` and `--forwarded-allow-ips="*"` (the ALB is the only ingress), or redirect URLs and Secure cookies break.
- **Cookies:** `Secure` flag set, domain unset (host-only), SameSite=Lax. Confirm Google OAuth's callback still sees the state cookie.
- **CloudFront `/api/*` behaviour:** forward cookies, query strings, `Authorization`, `X-CSRF-Token` and `Content-Type`; caching disabled; allow all HTTP methods.
- **Webhook URLs** for Razorpay, Mux and SES (SNS) point to production with production secrets.
- **Google OAuth** has the production redirect URI and the consent screen is published.
- **Mux upload CORS origin** is set to the production domain.
- **Time zone:** containers run in UTC; the app formats IST explicitly.
- **WeasyPrint** fonts are installed in the image (invoices and certificates render with the right fonts).
- **Pre-render build** can reach the production API (or a read-only build endpoint) during CI.
- **robots.txt** allows indexing in production (and still blocks staging).
- **SES** production access is approved and DKIM passes.

## Go-live checklist

- [ ] Business: entity, GSTIN, bank account, Razorpay KYC approved, live keys in Secrets Manager
- [ ] Legal: Terms, Privacy, Refund, Academic Integrity and Cookie policies published; grievance officer named; seller details in the footer (LEG-05, LEG-09)
- [ ] CA has approved the invoice format, SAC code and GST treatment
- [ ] Week 3 exit criteria all met
- [ ] Production smoke test: signup, Google login, real ₹1 test product purchase by UPI and card, invoice correct, refund in the Razorpay dashboard recorded in admin, video plays, certificate issues, webinar registration and reminder emails arrive
- [ ] Backups verified by the restore drill
- [ ] Alerts tested (trigger one of each)
- [ ] Staging still locked behind basic auth; production indexed; sitemap submitted to Google Search Console
- [ ] GA4 receives events only after consent
- [ ] Runbooks written: deploy, rollback, restore, rotate a secret, payment reconciliation
