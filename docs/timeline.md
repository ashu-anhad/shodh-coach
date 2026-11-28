> **STALE (28 Nov 2026):** this document was written for the earlier Python/FastAPI + React stack, which has been replaced by Next.js + PostgreSQL only (BRD v2.0). Use it for requirements and business rules only. It will be rewritten for Step 2. Current plan: [`docs/frontend-plan.md`](frontend-plan.md).

# One Academy: Build Timeline

Agreed: 30 October 2026
Team: founder + Claude Code
Launch scope: a narrow "sell and stream courses" MVP in 4 weeks. The rest of the BRD's [P1] list follows in months 2–3, then P2 and P3.

Related docs:
- Architecture diagram: [`architecture.svg`](architecture.svg); full plan page: [`one-academy-plan.html`](one-academy-plan.html)
- Step-by-step module guides: [`modules/README.md`](modules/README.md)
- Decisions log: [`decisions.md`](decisions.md)

## Stack

| Layer | Choice |
|---|---|
| Frontend | React + TypeScript (Vite), React Router v7 with build-time pre-rendering of public pages, TanStack Query, Tailwind CSS |
| Backend | FastAPI, Pydantic v2, synchronous SQLAlchemy 2.0 (psycopg 3), Alembic |
| Jobs | Celery workers + Celery beat, Redis as broker |
| Data | PostgreSQL 16, Redis 7, S3 + CloudFront |
| Video | Mux (direct uploads, signed playback) |
| Payments | Razorpay, integrated last, behind a `PaymentProvider` interface (mock provider until then) |
| Email | Amazon SES (Mailpit locally) |
| Hosting | Staging: one EC2 + Docker Compose + Caddy. Production: AWS ap-south-1 (ECS Fargate, RDS, ElastiCache, CloudFront, WAF) via Terraform |
| Monitoring | Sentry, structlog to CloudWatch, uptime monitor |

## 4-week MVP schedule

### Week 1: core path (development)

| Day | Build | Module guide |
|---|---|---|
| 1 | Repo (`web` + `api`), Docker Compose (Postgres, Redis, Mailpit), CI, typed API client, bare staging deploy | [00](modules/phase-1a-mvp/00-foundation.md), [01](modules/phase-1a-mvp/01-frontend-shell.md), [13](modules/phase-1a-mvp/13-deployment.md) |
| 2 | Data model; email + Google login, Redis sessions, concurrent-login limit, CSRF, roles, audit log, rate limits | [02](modules/phase-1a-mvp/02-identity-access.md) |
| 3 | Public site: home, catalogue, course and bundle pages, pricing, legal pages, pre-rendering and SEO | [04](modules/phase-1a-mvp/04-catalogue-public-site.md) |
| 4 | Course builder (sections, lessons, Mux upload); learner video player with progress | [05](modules/phase-1a-mvp/05-course-builder-video.md), [06](modules/phase-1a-mvp/06-learning-progress.md) |
| 5 | Cart and checkout with the **mock payment provider**, webhook-based enrolment, "My Learning" | [07](modules/phase-1a-mvp/07-commerce-checkout.md), [06](modules/phase-1a-mvp/06-learning-progress.md) |

### Week 2: complete the product (development)

| Day | Build | Module guide |
|---|---|---|
| 6 | GST invoice PDF (Celery), order history, transactional emails via SES | [07](modules/phase-1a-mvp/07-commerce-checkout.md), [10](modules/phase-1a-mvp/10-notifications.md) |
| 7 | Bundles, coupon codes, onboarding questionnaire, stage-aware roadmap | [07](modules/phase-1a-mvp/07-commerce-checkout.md), [03](modules/phase-1a-mvp/03-profile-roadmap.md) |
| 8 | Quizzes, certificates with public verification page | [08](modules/phase-1a-mvp/08-assessments-certificates.md) |
| 9 | Live sessions: listing, registration, Zoom link, email reminders (Celery beat) | [09](modules/phase-1a-mvp/09-live-sessions.md) |
| 10 | Admin views for orders, users and enrolments; CSV exports; **feature freeze** | [11](modules/phase-1a-mvp/11-admin-backoffice.md) |

### Week 3: payments, testing, debugging, enhancements

| Day | Work | Guide |
|---|---|---|
| 11–12 | Razorpay provider, Checkout on the frontend, webhook signature check (test mode) | [07](modules/phase-1a-mvp/07-commerce-checkout.md) |
| 13–15 | [Payment test matrix](qa/payment-matrix.md), end-to-end journeys, security checklist, real-phone testing, load test (500 concurrent users), bug fixes, small enhancements | [12](modules/phase-1a-mvp/12-testing-qa.md) |

### Week 4: hosting, deployment, environment fixes

| Day | Work |
|---|---|
| 16 | Terraform: network, RDS, ElastiCache, S3, ECR; secrets in Secrets Manager |
| 17 | Terraform: ECS services, ALB, CloudFront, ACM, WAF, DNS; first production deploy; migrations and seed |
| 18 | Live keys for Razorpay (after KYC) and Mux, Google OAuth production URI, SES production; real ₹1 purchases and refunds |
| 19 | Content upload, alerts and uptime checks, [restore drill](runbooks/restore.md) |
| 20 | Soft launch to Phase 0 learners, fix environment issues, public launch |

Guide: [13](modules/phase-1a-mvp/13-deployment.md); runbooks: [deploy](runbooks/deploy.md), [rollback](runbooks/rollback.md), [secret rotation](runbooks/secret-rotation.md), [payment reconciliation](runbooks/payment-reconciliation.md).

## Payment approach

- Checkout is built against a `PaymentProvider` interface: `create_order`, `verify_webhook`, `fetch_payment`, `fetch_order_payments`, `refund`.
- Weeks 1–2 use a mock provider whose "Pay (test)" button sends a simulated webhook to the real webhook endpoint (including a duplicate-delivery option).
- Access is granted only from a verified webhook. A unique `event_id` makes repeats harmless, and the order, enrolments and invoice number commit in one transaction.
- Razorpay test keys are available before KYC approval; live keys go in during week 4.
- If KYC isn't approved by launch: launch with free previews and a waitlist, or let admins enrol buyers manually after a bank transfer (FR-PAY-12).

## Handled manually at launch

| Feature | Interim process | Built in |
|---|---|---|
| Refunds | Razorpay dashboard, then "Mark refunded" in admin | month 2 ([14](modules/phase-1b-complete-p1/14-refunds-credit-notes.md)) |
| Doubts and support | WhatsApp group and support email | month 2 ([16](modules/phase-1b-complete-p1/16-support-desk.md)) |
| Mentoring | booked over WhatsApp | months 2–3 ([17](modules/phase-1b-complete-p1/17-mentoring-work-review.md)) |
| Memberships | sell bundles instead | months 2–3 ([15](modules/phase-1b-complete-p1/15-memberships-subscriptions.md)) |
| WhatsApp/SMS notifications, mobile OTP login | email only; Google or email login | month 2 ([18](modules/phase-1b-complete-p1/18-messaging-channels.md)) |
| Assignments | shared by email if needed | months 2–3 ([19](modules/phase-1b-complete-p1/19-assignments-grading.md)) |
| Reports | CSV exports and GST summary | month 2 ([20](modules/phase-1b-complete-p1/20-reports-analytics.md)) |

## After launch

| When | Scope | Modules |
|---|---|---|
| Months 2–3 | Rest of [P1]: refunds and credit notes, memberships, support desk, mentoring, WhatsApp/SMS/OTP and in-app notifications, assignments and cohorts, full reports | 14–20 |
| Months 4–10 | P2 growth: reviews, blog, resources, referrals, affiliates, campaigns, work review, community, external instructors and payouts, institutions and FDP, AI tutor, PWA, 2FA, Meilisearch | 17, 21–27 |
| Month 11+ | P3 scale: AI research assistant suite, native apps, Hindi and regional languages, SSO and LTI, international payments, digital credentials | 25–27 |

## Prerequisites (start in parallel now)

1. Business entity, GSTIN, and Razorpay KYC submission (longest lead time)
2. Accounts: AWS, Mux, Google OAuth client, domain, Sentry, GitHub
3. SES production access request (week 2)
4. Terms of Use, Privacy Policy, Refund Policy, Academic Integrity Policy, Cookie Policy
5. At least 2–3 courses recorded and edited, with prices decided
6. CA review of the invoice format and GST treatment
7. For month 2: WhatsApp Business verification and template approval, DLT registration for SMS

## Open decisions

| Decision | Owner | Needed by |
|---|---|---|
| Production database single-AZ vs Multi-AZ at launch | founder | week 4 |
| GST-inclusive display, SAC code and rate (Q-06) | CA | week 2 |
| Refund policy values (Q-05) | founders | month 2 |
| DRM at launch (Q-08) | founders | before premium content |
| Zoom vs Google Meet (Q-09) | founders | day 9 |
| Instructor revenue share and payout terms (Q-10) | founders | before external instructors |
