# Step 2 plan: the backend

Status: **B0 to B6 are built and committed. B7a (code hardening) is built (uncommitted); B7b (launch) waits on the founder's items in [`go-live.md`](go-live.md).** B7a delivered: an OWASP security review with 4 fixes, a content security policy and HSTS, abuse limits with tests, the public forms on the server, live Google sign-in, structured logs for Vercel, Vercel Web Analytics, the pg_cron scheduler script, data checks (`npm run db:verify`), a first-admin command, a load test at 500 users (p95 4 ms locally), a CSP and accessibility audit of 29 pages, a "payments needing a refund" panel, and rewritten runbooks. The live email provider was deferred by the founder and is the first launch blocker. B6 (studio, admin and video) delivered: every admin action on the server with its permission and an audit entry (users, roles, enrolments, CSV import, catalogue, bundles, mentors, site content, help, testimonials, resources with real files, certificates, coupons, plans, templates, leads, role permissions, settings); admin lists searched, sorted and paged on the server with CSV export; the dashboard and the six reports computed in SQL (equal to the prototype's on the sample data); the live role table sent with the session; every email sent from an editable template (a switched-off template sends nothing); Mux direct uploads, signed webhooks and signed playback for lesson videos and session recordings; lesson PDFs and files stored in PostgreSQL. B5 (live and support) delivered: live session registration for guests and learners with access rules, waitlist promotion (also when seats are added), join links only for seated people, host and manager session editing with pasted meeting links (D6), time-change emails, cancellation with full refunds of paid tickets, attendance, end of session and feedback; mentoring bookings with slots locked per mentor, Premium included sessions, member discounts, payment through orders with a 30-minute hold, cancellation (refunded until 24 hours before), rescheduling (twice, until 24 hours before), mentor availability with a standing meeting link, notes, action items and no-shows; doubts with course access checks, monthly quotas, stored answer deadlines, file attachments, staff answers scoped by course, assignment and escalation; tickets with gapless numbers, internal notes and assignment; the `sessions.remind` (24 h and 1 h) and `doubts.sla` jobs, each firing once. B4 (commerce) delivered: server-side quotes and coupons (held by unpaid orders), orders with gapless order, invoice and credit note numbers, Razorpay provider over its REST API (test mode by `PAYMENT_PROVIDER=razorpay`) and a mock gateway, signed webhooks with de-duplication, browser callback checked by signature and with the gateway, pending-order reconciliation and expiry job, instant fulfilment that cannot run twice, GST invoice, credit note and certificate PDFs (pdf-lib), refunds with server-side eligibility and gateway refunds by job, memberships with renewal orders, grace, expiry and restore, offline payments and "Reconcile now" for finance, free enrolment with a zero order. The 16 payment matrix cases are automated tests (`docs/qa/payment-matrix.md`). B3 (learning) delivered: my-learning slice, free enrolment, server-checked access and locks, progress and resume, quiz marking with hidden answers, assignment upload (4 MB, in PostgreSQL), grading and announcements, reviews, certificate issue and public verification. Moved out of B3: doubts (to B5), certificate PDF (to B4, with invoice PDFs). B2 (catalogue and content) delivered: public snapshot and cache, search, resource downloads, SEO (metadata, JSON-LD, sitemap, robots), studio authoring and review workflow, quiz and assignment builders, shared validation rules (`src/lib/studioRules.ts`). B1 (identity) delivered: sign-up, login, logout, sessions, CSRF and origin checks, rate limits and lockout in PostgreSQL, email verification, password reset and change, mobile OTP, Google sign-in (interface and development chooser; live Google needs credentials), consent, onboarding, profile, notification preferences, data export, deletion request. The browser can run in API mode (`NEXT_PUBLIC_MODE=api`) against it. Earlier B0 notes: Done so far: Drizzle schema for all 51 tables (`src/server/db/schema.ts`), the first migration plus a security migration (`drizzle/`), and `npm run db:migrate` and `npm run db:check`. The migrations are tested on an in-memory PostgreSQL. **Applied to the Supabase project on 28 Nov 2026 (checks pass: extensions, row-level security, no public grants, counters). Also built and tested on an in-memory PostgreSQL: shared errors and validated settings, the database client, the API route wrapper (`src/server/api.ts`) with `/api/health`, provider interfaces with test versions, the job runner with `/api/jobs/run`, the audit helper, and the sample-data loader (`npm run db:seed`). **The sample data has not been loaded into the Supabase project** (it holds demo accounts with a public password; load it only into a development or staging project).** Step 1 (the frontend prototype, `docs/frontend-plan.md`) is complete through Round 7.

Stack, fixed by the BRD v2 and the founder: **one Next.js app plus PostgreSQL, nothing else.** Third-party services stay external: Razorpay (payments), Mux (video), an email provider, an SMS/WhatsApp provider, Google sign-in, Zoom or Google Meet (live sessions). No Redis, no queue, no object store (BRD v2 section 22).

## 1. The idea in one paragraph

The prototype already has a clean seam: every change goes through `src/lib/services/*` (async functions that throw `AppError`), and the data shapes are in `src/lib/types.ts`. Step 2 moves that logic to the server. Each service function becomes an API route handler that checks the session, checks permissions, validates with zod, and talks to PostgreSQL through Drizzle. The browser keeps the same function names, which now call `fetch`. The pure helpers (`pricing.ts`, `slots.ts`, `reports.ts`, `studio.ts`, `search.ts`, `learning.ts`) are shared by both sides, so the rules cannot drift.

## 2. Decisions needed before we start (blockers)

| # | Decision | Why it matters | My recommendation |
|---|---|---|---|
| D1 | **Where does the app run?** (BRD Q-17) The site is already on Vercel. | The BRD design runs a job loop inside long-lived containers. Vercel runs short-lived functions: no in-process loop, request bodies are small (roughly 4.5 MB, to verify at build time), and each request may open a new database connection. | **Stay on Vercel for the MVP.** Run background jobs by calling `/api/jobs/run` every minute (same `SKIP LOCKED` job table, just a different trigger). Vercel Cron on the free plan may be limited to once a day (verify); Supabase's own `pg_cron` with `pg_net` can call the endpoint every minute instead, at no extra service. Use a pooled database connection. Revisit a container host if jobs or uploads outgrow this. |
| D2 | **Which managed PostgreSQL, in which India region?** | Data residency, latency, backups with point-in-time recovery, connection pooling. | **Decided by the founder: Supabase Postgres.** Create the project in the South Asia (Mumbai) region, on a paid plan for production (the free plan pauses idle projects and has limited backups). Add point-in-time recovery before launch. See section 3a for how we use it. |
| D3 | **File limit on this hosting** (BRD Q-16 said 25 MB in the database). | Uploads through Vercel functions are capped far below 25 MB. | Two options: (a) lower the MVP limit to about 4 MB per file and link larger datasets; (b) use Supabase Storage for uploads only, with signed upload URLs that bypass the function limit (BRD section 22.3 allows object storage later, so this is a small deviation that you would need to accept). I recommend (a) for launch and (b) if scholars need to upload bigger files. |
| D4 | Email provider | Verification, receipts, reminders. | Resend or Amazon SES behind an `EmailProvider` interface. |
| D5 | SMS/WhatsApp provider (OTP, reminders) | India needs DLT-registered SMS and a WhatsApp Business account, which take days to approve. | Start the DLT and WhatsApp approvals now. MSG91 or Gupshup behind a `MessageProvider` interface. |
| D6 | Live sessions: create Zoom/Meet links through the API, or paste links by hand for launch? | The API route adds an integration. | Paste links by hand at launch (the prototype already works this way). Add the API later. |
| D7 | Razorpay account and KYC status | Live keys need KYC. | Build against test mode; KYC runs in parallel. |
| D8 | CA confirmation: legal entity, GSTIN, SAC code, invoice format | Invoices and credit notes are legal documents. | Needed before go-live, not before building. |
| D9 | Domain | `shodhcoach.com` (confirm; the code still says `.in`). | Decide before email DNS (SPF/DKIM) is set up. |
| D10 | Keep the demo mode? | The prototype's browser store is great for sales demos. | Keep it behind a flag (`NEXT_PUBLIC_MODE=demo`), delete after launch if unused. |

## 3. Architecture

```
Browser (React)                      Server (Next.js route handlers)               PostgreSQL
 pages -> hooks -> api client  --->  /api/*  -> session -> permission -> zod  ---> Drizzle
 (same service names)                          -> service rules (shared helpers)     tables
                                     /api/webhooks/razorpay, /mux      ---> jobs table <--- /api/jobs/run (cron)
```

- **Folders:** `src/server/` (db schema, queries, route logic, providers), `src/app/api/**` (thin route handlers), `src/lib/services/*` (browser API client with unchanged signatures), shared pure code stays in `src/lib/`.
- **Errors:** the same `AppError(code, message, status)` shape, returned as JSON `{ code, message }`, so every existing form that shows `errorMessage(e)` keeps working.
- **Validation:** zod schemas per route, shared with the forms where it helps.
- **Never trust the browser.** Prices, coupons, GST, access checks, refund eligibility and permissions are recomputed on the server. The client copy is for display only.
- **Providers behind interfaces:** `PaymentProvider` (Razorpay + mock), `EmailProvider`, `MessageProvider`, `VideoProvider` (Mux), `FileStore` (PostgreSQL now), `Clock` (for tests).
- **Jobs:** a `jobs` table (`run_at`, `attempts`, `locked_until`, `payload`) claimed with `FOR UPDATE SKIP LOCKED`, plus a `schedules` table for recurring work. Every job is idempotent (BRD NFR-09).
- **Auth:** argon2 password hashes, session rows in PostgreSQL, httpOnly cookie, CSRF token, rate limits and lockout as counters in PostgreSQL, Google sign-in, mobile OTP via the message provider.

### 3a. How we use Supabase

We use Supabase as **managed PostgreSQL only**, as the BRD decided. That means:

- **No Supabase Auth, Realtime or Edge Functions.** Login, sessions and permissions stay in our own tables and code, so the app is not tied to Supabase and the rules are tested in our repo.
- **The browser never talks to the database.** Turn off the Supabase Data API (PostgREST) or, at minimum, enable row-level security with no public policies on every table, and never ship the anon key. Only our server connects, with the database password kept in Vercel environment variables.
- **Connection pooling:** the app connects through Supabase's pooler (Supavisor, transaction mode) because Vercel functions are short-lived. In this mode Drizzle must run without prepared statements. Migrations use the direct connection, not the pooler.
- **Extensions:** `pg_trgm` (fuzzy search), `unaccent`, and `pg_cron` plus `pg_net` if we trigger jobs from the database. All are available on Supabase.
- **Backups:** daily backups come with the paid plans; point-in-time recovery is a paid add-on and is what meets the BRD's recovery targets. The restore drill in B7 uses it.
- **Environments:** one Supabase project for production, one for staging. Preview deployments use staging; never point a preview at production data.
- **Migrations** are Drizzle migration files in the repo, applied by CI to staging and by a manual approved step to production. We do not edit the schema in the Supabase dashboard.
- **Lock-in:** because we use plain PostgreSQL and standard SQL, moving to another host later means a dump and restore plus changing the connection string.

Things to confirm when the project is created: that the Mumbai region is offered on your plan, the exact backup and PITR terms, and the connection limits for your compute size.

### How the screens get their data (the biggest migration risk)

Today about 100 pages read from one in-memory object with `useAppState(selector)`. Rewriting every page at once is too risky. Plan:

1. **Public catalogue slice** (courses, bundles, stages, sessions, mentors, resources, help, site content, settings): served by a cached `/api/public` snapshot, revalidated on admin changes. The existing selectors keep working.
2. **"My data" slice** (my enrolments, progress, orders, notifications, doubts, bookings, tickets, certificates, subscription): `/api/me`, refreshed after each mutation.
3. **Studio and admin** read through paginated, filtered endpoints with a small query hook (TanStack Query), because they must not load every user and order. `DataTable` gets server-side search, sort and paging.
4. The browser store becomes a **cache** filled by 1 and 2. Pages migrate to query hooks one area at a time; the old selector API stays until the last page moves.

Public pages move to server rendering for SEO (metadata, sitemap, robots, schema markup) in the content phase.

## 4. Database

About 45 tables, one per prototype collection. Money is `integer` paise, times are `timestamptz`, ids are text or uuid, status fields are Postgres enums, every foreign key is indexed.

| Area | Tables |
|---|---|
| Identity | `users`, `sessions`, `auth_tokens` (verify, reset, OTP), `user_roles`, `role_permissions`, `rate_limit_counters`, `audit_log` |
| Catalogue | `categories`, `stages`, `courses`, `course_instructors`, `sections`, `lessons`, `bundles`, `bundle_courses`, `resources`, `files` |
| Learning | `enrolments`, `lesson_progress`, `quizzes`, `quiz_questions` (JSONB options), `quiz_attempts`, `assignments`, `submissions`, `reviews`, `certificates`, `announcements` |
| Commerce | `orders`, `order_items`, `payments` (attempts, gateway ids), `webhook_events` (dedupe), `invoices` (sequence), `coupons`, `coupon_redemptions`, `refunds`, `plans`, `subscriptions` |
| Live and support | `live_sessions`, `session_registrations`, `session_feedback`, `mentors`, `mentor_availability`, `mentoring_bookings`, `doubts`, `doubt_replies`, `tickets`, `ticket_messages`, `leads` |
| Platform | `notifications`, `notification_templates`, `email_log`, `jobs`, `schedules`, `site_content` (JSONB), `settings` (JSONB) |

Rules the database enforces, not just the app: unique email, unique order and invoice numbers from sequences, one review per learner per course, one certificate per course per learner, coupon usage counted in the same transaction as the order, enrolment unique per (user, course, source).

## 5. Phases

Each phase ends with the checks green: lint, typecheck, unit tests, integration tests against a real PostgreSQL, build, and the browser journeys for that area. As in Step 1, the end-to-end browser run happens once per phase.

| Phase | Scope | Done when |
|---|---|---|
| **B0 Foundations** | Drizzle schema and migrations for all tables, seed script that loads the prototype's sample data, env handling, health check, CI with a PostgreSQL service, API conventions, test harness, provider interfaces with mock implementations, job table and runner, audit helper. Decisions D1, D2 settled. | Migrations run up and down, seed loads, a sample route is tested end to end in CI. |
| **B1 Identity** | Sign-up, login, logout, sessions, CSRF, rate limit and lockout, verify email, reset password, OTP, Google, policy consent, onboarding, profile, notification preferences, data export, deletion request. Email provider live in test. Admin user management. | The prototype's auth and account journeys pass against the API. A learner cannot read another's data (negative tests). |
| **B2 Catalogue and content** | Public snapshot and caching, search (full-text plus trigram), site content and settings from the database, SEO (server-rendered metadata, sitemap, robots, schema), studio course authoring and review workflow, quiz and assignment builders, resources. | Public pages render from the database, drafts stay hidden, studio authoring round-trips. |
| **B3 Learning** | Enrolment-gated access, progress and resume, quizzes, assignments with file upload (D3), doubts, reviews, announcements, completion and certificate issue, certificate PDF, public verification. | A learner can finish a course and verify the certificate. Access checks tested for every lesson type. |
| **B4 Commerce** | Server-side pricing and coupons, orders, Razorpay provider (test mode), signed webhooks with de-duplication, reconciliation job, instant fulfilment, GST invoices and credit notes as PDF with gapless numbering, refunds and eligibility, memberships and renewals (grace, expiry, restore), offline payments. | The 16 cases in `docs/qa/payment-matrix.md` pass in test mode. No double fulfilment under retries. |
| **B5 Live and support** | Session registration, waitlist promotion, reminders (24 h, 1 h) as jobs, meeting links (D6), attendance, mentoring bookings with payment and cancellation rules, tickets, doubts with deadlines and escalation jobs. | Reminder and SLA jobs fire once, even if the runner is called twice. |
| **B6 Studio, admin and video** | All admin services moved server-side with permissions and audit, roles editor, reports as SQL with CSV, notification templates actually used by emails, Mux upload and signed playback, file storage. | Every admin action is permission-checked on the server and appears in the audit log. |
| **B7 Hardening and launch** (B7a code done; B7b launch open) | Security review (OWASP top 10, dependency audit), abuse and rate-limit tests, backup and restore drill, error tracking and analytics, load test, accessibility regression, data checks, rewritten runbooks (deploy, rollback, restore, payment reconciliation), go-live checklist, Razorpay live keys, domain and email DNS, CA sign-off on invoices. | The go-live checklist is signed off. |

## 6. Testing approach

- **Unit tests** for shared pure code (already 150+).
- **Integration tests** for every route against a real PostgreSQL started in CI. The prototype's service tests are ported: the same scenarios, now through the API. These are the safety net for the migration.
- **Security tests:** each route gets a "wrong user" and "wrong role" test.
- **Contract:** the browser API client and the server share types, so a mismatch fails the typecheck.
- **Browser journeys:** the existing smoke test runs against the real backend by switching the demo flag off; UJ-01 to UJ-07 journeys are added in Round 8 of Step 1 and reused here.

## 7. Risks and how we handle them

| Risk | Mitigation |
|---|---|
| Migrating about 100 pages that read one big object | The cache approach in section 3 keeps pages working while data sources move, one area per phase. |
| Hosting limits on Vercel (function time, upload size, jobs) | Decisions D1 and D3. Keep jobs small and idempotent. PDF generation measured early in B3. |
| Serverless database connections | Supabase pooler in transaction mode, no prepared statements, short queries. |
| Database exposed by accident through the Supabase Data API | Disable the Data API or enable row-level security with no policies, keep the anon key out of the app, test it in B0. |
| Free-plan project pausing or limited backups | Use a paid plan for staging and production. |
| Payments and tax correctness | Server-side pricing only; webhook de-duplication; invoice numbers from a sequence in the same transaction; CA review. |
| Third-party approvals take time (DLT, WhatsApp, Razorpay KYC) | Start them during B0. |
| Data loss | Point-in-time recovery plus a restore drill in B7 (BRD R-12). |
| Scope creep | P1 only, as in Step 1. P2 and P3 stay out unless you say so. |

## 8. Size

Step 1 took eight rounds. Step 2 has eight phases, and B0, B4 and B6 are the heaviest. Counting as the progress file does, I expect roughly 1 to 3 Pro sessions per phase, so about 12 to 20 sessions in total. That is an estimate, not a promise; B4 and B7 depend on provider approvals and review feedback that are outside the code.

## 9. What I need from you to start B0

1. D1, D3 and D9 (hosting, file limit, domain). D2 is decided: Supabase.
2. Start the DLT/WhatsApp and Razorpay KYC processes (D5, D7).
3. Confirm the demo mode decision (D10).
4. Say whether Round 8 of Step 1 (polish and QA) goes before or after B0. My suggestion: do Round 8 first, so the backend is built against a finished frontend.
