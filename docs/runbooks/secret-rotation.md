> **STALE (28 Nov 2026):** this document was written for the earlier Python/FastAPI + React stack, which has been replaced by Next.js + PostgreSQL only (BRD v2.0). Use it for requirements and business rules only. It will be rewritten for Step 2. Current plan: [`docs/frontend-plan.md`](../frontend-plan.md).

# Runbook: rotate a secret

**Use when:** a secret may have leaked (committed, pasted, laptop lost, ex-team member), on a schedule (every 12 months), or when a provider forces it.
**Where secrets live:** AWS Secrets Manager `one-academy/prod/*`, injected into ECS tasks as environment variables. Staging uses the `.env` file on the staging server. GitHub only holds the OIDC role, no AWS keys.

## General steps

1. Create the new value at the provider (keep the old one working if the provider allows two at once).
2. Update Secrets Manager:
   ```bash
   aws secretsmanager put-secret-value --secret-id one-academy/prod/<NAME> --secret-string '<new>'
   ```
3. Force new tasks so they read it:
   ```bash
   for svc in api worker beat; do
     aws ecs update-service --cluster one-academy --service $svc --force-new-deployment
   done
   ```
4. Verify the feature that uses the secret (table below).
5. Revoke the old value at the provider.
6. If it leaked: check provider logs for misuse in the exposure window and note it in `docs/incidents/`.

## Per secret

| Secret | Create new at | Effect of rotating | Verify |
|---|---|---|---|
| `SECRET_KEY` | generate: `python -c "import secrets; print(secrets.token_urlsafe(64))"` | invalidates email verification and email-change links in flight, and mock webhook signatures. Sessions live in Redis so users stay logged in | sign up a test user and verify the email |
| `DATABASE_URL` password | RDS: `aws rds modify-db-instance --master-user-password` (or rotate the app user with `ALTER ROLE`) | brief connection errors during the switch: do it at low traffic | `/api/health` |
| `RAZORPAY_KEY_ID` / `RAZORPAY_KEY_SECRET` | Razorpay dashboard → API keys → regenerate | old key stops at once: checkouts open during the switch fail; do it at low traffic | ₹1 test purchase |
| `RAZORPAY_WEBHOOK_SECRET` | Razorpay dashboard → webhook → edit secret | webhooks fail signature until the app has the new secret: update the app **first**, then the dashboard, then run reconciliation for the gap | resend a webhook from the dashboard; check `/admin/orders` |
| `MUX_TOKEN_ID` / `MUX_TOKEN_SECRET` | Mux dashboard → access tokens (create new, then delete old) | none if created first | upload a short video in the studio |
| `MUX_SIGNING_KEY_ID` / `MUX_SIGNING_PRIVATE_KEY` | Mux → signing keys (create new, delete old after deploy) | playback tokens issued with the old key stop working when it's deleted: wait 6 h (token TTL) before deleting | play a lesson |
| `MUX_WEBHOOK_SECRET` | Mux → webhooks | same pattern as Razorpay webhook | upload a video; it reaches `ready` |
| `GOOGLE_CLIENT_SECRET` | Google Cloud console → credentials → add secret, then disable old | none if added first | Google login |
| SES (IAM role) | uses the task IAM role, no static key | n/a | n/a |
| `GITHUB_DISPATCH_TOKEN` | GitHub fine-grained token, repo-scoped, `contents: read` + `actions: write` | content rebuilds stop until updated | publish a course; workflow runs |
| `SENTRY_DSN` | Sentry project → client keys | errors not reported until updated | trigger a test error |

## Staging

Edit `.env` on the staging server, then `docker compose up -d` to restart the containers. Staging and production must never share secrets.
