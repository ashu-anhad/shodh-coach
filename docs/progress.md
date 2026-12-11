# Build progress and how to resume

**Last updated:** 11 Dec 2026 (course flow redesign on `feature/course-flow-redesign`; local copy of production for development)
**Working branch:** `feature/course-flow-redesign` (from `develop`). `develop` is Vercel's production branch: every push deploys production.
**Model and plan:** Claude Sonnet 5.5 on a Pro plan. Limits are tight: build one round at a time and update this file after each finished item.

## Resume here

**12 Dec 2026: read [`docs/handover.md`](handover.md) first.** It has the current state of the YouTube switch (steps 1–7 done and checked, uncommitted; step 8, our own live chat, remains), the uncommitted "Preview as learner" fix, how to run things locally, and what must happen before going live (migrations 0006 and 0007 on production, the founder's YouTube and Mux tasks).

**11 Dec 2026: admin UX redesign, part 1 (courses).** The founder found the admin panel clumsy and asked for an easy flow for adding, editing, publishing and archiving courses. Choices (in `docs/decisions.md`): managers publish directly, courses first (other admin areas later, one at a time), one Courses screen in both Admin and Studio.

Delivered on `feature/course-flow-redesign` (see the commit for the state; first thing next session: `git log -1` and `git status`):
- `src/lib/courseLifecycle.ts`: the lifecycle (submit, withdraw, approve, reject, publish, unpublish, archive, restore) and delete rules, shared by browser services, server and screens; `courseReadiness` items now carry the editor step.
- Server (`src/server/studio/courses.ts`): status changes through the shared rules (status-checked update, so two clicks at once cannot both win), `deleteCourse`, `duplicateCourse`, `createCourse` with stage, category and price; routes `DELETE /api/studio/courses/[id]`, `POST …/[id]/duplicate`. Demo services mirror them.
- Screens: `CoursesScreen` (filters with counts in `?status=`, search, review banner, next step per course), `NewCourseDialog`, `CourseEditor` (four steps in `?step=`, checklist that links to the step, status-aware main button and More menu in `CourseActions`, unsaved-change tracking in `EditorParts`), reworked `CourseForms` and `CurriculumEditor`; `ActionMenu` and `ConfirmDialog` in `src/components/ui`; Admin mirrors of the editor, quiz and assignment pages under `/admin/courses/[id]`. `ReviewPanel` removed.
- Bugs fixed that were live in production: instructors could not save Basics in API mode; new video/PDF/file lessons could not take an upload before a full save; a studio save unmounted the editor; the editor could start from the public copy (no lesson text). Details in `docs/decisions.md`.
- Tests: 20 studio server tests (8 new), `src/lib/courseLifecycle.test.ts` (4), the studio part of `e2e/smoke.mjs` rewritten for the new flow and run in demo mode (15 checks pass). An API-mode browser walk-through (instructor builds and submits, manager approves, unlists, republishes, archives, restores, duplicates, deletes; 360 px) passed apart from checks in the script itself; the script was temporary (`e2e/.tmp`, deleted).
- **5 unit tests were already failing before this work** (date-dependent sample data: `support.test.ts` plan tier, mentoring refund and reschedule; `search-resources.test.ts` member resources; `live.test.ts` HTTP registration). Not fixed yet.

**Local development now uses a local copy of production**, not the live database: database `shodhcoach` in the Mac's PostgreSQL 18 (`/Library/PostgreSQL/18`, port 5432), through `.env.development.local` (git-ignored; mock email, video and payments). `npm run db:*` scripts still act on production. Refresh steps in `docs/running-locally.md`.

Next: the founder reviews the course flow in the browser; then the next admin area to redesign (founder to pick, e.g. users, orders or site content). Deploying means merging the branch into `develop` (production) when the founder says so.

### Before 11 Dec

**Production runs in API mode** at https://www.shodhcoach.com since 28 Nov 2026: Vercel functions in Singapore (`sin1`), database a **new Supabase project in Singapore** (ref `tdacaxxprkynwwmzzqza`, pooler `aws-0-ap-southeast-1.pooler.supabase.com:6543`). The first project (Tokyo, ref `juuhroeazsccyfspkdhu`) held only the schema and is no longer used: **the founder should delete it**. The new database has all 6 migrations (`db:check` passes), the reference data (`npm run db:bootstrap`: 40 role permissions, 8 stages, 6 categories, 3 plans), the pg_cron scheduler (every minute, replies 200), and the first super admin **ashuanhad@gmail.com**. `npm run db:verify` passes. The catalogue is empty and the site is open (founder's choice). Email goes through **Resend** (domain verified; test send succeeded). Local development used to run in API mode against the same live database; since 11 Dec `npm run dev` uses a local copy instead (see above). `.env.local` holds `NEXT_PUBLIC_MODE=api`, `DATABASE_URL`, `DB_HOST`/`DB_PASSWORD` (Singapore), `CRON_SECRET`, `SESSION_SECRET`, `EMAIL_PROVIDER`, `EMAIL_API_KEY` and the Mux values.

Found and fixed while switching (`1b7a08f`): with Supabase's transaction pooler, postgres.js pipelining made any request with more queries in flight than the pool hang forever (the public catalogue: 8 at once on a pool of 3); `max_pipeline: 1` in `src/server/db/client.ts`. Production after the fix: `/api/public` 1.9 s cold and 0.5 s warm, search 0.8 s, health reports 9 ms database latency.

**Content (28 Nov):** 7 master courses are published (one per PhD stage), taught by Pallavi Singh (singhpallavi738@gmail.com, no password yet: she uses "Forgot password"); designed cover art; "New course" instead of empty ratings. Their videos and lesson files still need uploading in the studio, and Pallavi's profile (headline, bio, photo) needs her real details.

First step next session: upload the course videos and files (or decide which lessons stay text), update Pallavi's profile, then add the remaining content through Admin (courses, mentors, help, site content) or decide on draft test courses; then the rest of `docs/go-live.md` (Razorpay live, seller tax details and CA sign-off, Google OAuth client, backups and restore drill, uptime monitor, OTP decision, Vercel Analytics on). The founder should also reset the Singapore database password and the Resend API key (both pasted in chat) and update `.env.local` and Vercel.

Founder's choices for B7 (28 Nov, in `docs/decisions.md`): email through Resend (first deferred, then chosen the same day); domain shodhcoach.com; error tracking is Vercel logs only; analytics is Vercel Web Analytics; scheduler is Supabase pg_cron; build live Google sign-in now; load test locally now, staging later.

B7a delivered:
- **Security review** (OWASP top 10, by a review agent over `src/server` and `src/app/api`): 4 findings, all fixed with regression tests checked to fail without the fix. (1, high) a course-only session could be "bought" for 0 through checkout, seating the buyer with the join link and recording: checkout now prices only `paid` sessions, refuses a session line without a price, and fulfilment seats only `paid` sessions. (2, medium) an instructor's curriculum save could take over another course's quiz or assignment by id: refused now. (3, medium) open redirect in `next` with tab or newline tricks: `safeNext` parses the URL and keeps it on the site. (4, low) the OTP request said which mobile numbers have accounts: same reply now (demo mode too; the OTP page says "if an account uses this number"). Sign-up still says "email taken" (decision recorded). `npm audit --omit=dev`: 0 vulnerabilities.
- **Headers** (`src/config/securityHeaders.ts`, applied in `next.config.ts`; removed from `vercel.json`): CSP without nonces (no eval in production, no framing, scripts from the site, Razorpay and Vercel only, Mux and Razorpay origins allowed), HSTS in production, nosniff, referrer, permissions and opener policies. Zod runs jitless in the browser (`src/components/layout/ClientSetup.tsx`) so its eval probe is not reported.
- **Abuse limits** (`src/server/abuse.test.ts`): new public `/api/leads` (contact, institutional enquiry, newsletter; before, API mode kept them only in the browser) with 10 an hour per network and 5 a day per address; certificate checks 30 a minute per network; tickets 10, new doubts 20, replies 60, assignment uploads 30, mentoring bookings 10 an hour per learner. One `clientIp()` helper in `src/server/auth/rate.ts`.
- **Google sign-in, live** (`src/server/providers/google.ts`, `googleStart` and `googleCallback` in `src/server/auth/handlers.ts`, `/api/auth/google/callback`, `src/components/auth/GoogleButton.tsx`, tests in `src/server/auth/google.test.ts`): OIDC code flow with PKCE, state and nonce; `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`; errors land on `/login?error=...` with a message. Without credentials: the development chooser, or "not available" in production.
- **Logging** (`src/server/log.ts`): JSON lines for 500s (with request id and stack), 503s, requests over 1 s, job retries and failures, reconcile and Google failures.
- **Analytics**: Vercel Web Analytics (`@vercel/analytics`, `src/components/layout/SiteAnalytics.tsx`), only on Vercel, query strings dropped.
- **Scheduler**: `scripts/schedule-jobs.mjs` (`npm run db:schedule`; plan by default, `--apply`, `--status`, `--remove`), secrets in Supabase Vault. Not applied.
- **Data checks**: `src/server/dataChecks.ts` (15 checks, tested on the sample data), `npm run db:verify` (read-only). **First admin**: `npm run db:admin -- email` (`scripts/make-admin.mjs`, audited).
- **Load test**: `scripts/load-test.mjs` (`npm run load-test`), results in `docs/runbooks/load-test.md`. `DB_POOL_MAX` setting (default 3).
- **Browser audit**: `e2e/audit.mjs` (`npm run e2e:audit`, axe-core added as a dev dependency). It found and B7a fixed: the admin dashboard tiles' `<dl>` markup (link inside `<dt>` now, whole tile still clickable), and `/api/public` hanging in Chrome on a stale-while-revalidate copy (browsers now `no-cache` with the ETag; Vercel's CDN keeps it 60 s).
- **Finance**: "Payments needing a refund" panel on Admin, Orders (`src/components/admin/FlaggedPayments.tsx`, `POST /api/admin/payments/[id]/resolve`, audited); Reconcile now also on expired and failed orders in API mode.
- **Domain**: real addresses now `@shodhcoach.com` (sender, support, grievance, calendar UID); `SEED_VERSION` b7-1.
- **Docs**: `docs/go-live.md` (checklist with owners and sign-off), runbooks rewritten for Vercel and Supabase (`deploy`, `rollback`, `restore` with the drill, `payment-reconciliation`, `secret-rotation`, new `load-test`), `.env.example` (Google, cron), `docs/running-locally.md`, `CLAUDE.md` commands, `docs/decisions.md`, `docs/backend-plan.md`.
- Known gaps: email delivery waits on the Resend domain verification; OTP SMS is a mock (go-live 1.3); no error alerting (Vercel logs only); restore drill and staging load test not run (need the founder's Supabase plan and a staging project); GA4 and marketing pixels not added; the cookie banner asks about analytics cookies that do not exist yet (go-live 2.7).

**Before B7:** B6 (studio, admin and video) is committed in `0a45c54` and migrated (`0005_studio_video`, 56 tables).

Founder's choices for B6 (28 Nov, in `docs/decisions.md`): true server paging for admin lists; the real Mux provider now (the mock stays the default until keys exist); a switched-off template sends nothing, security emails included; session recordings on Mux are part of B6.

B6 delivered:
- **Shared rules and templates:** `src/lib/adminRules.ts` (admin validation used by the demo and the server, same messages); `src/lib/templates.ts` (every message key with its variables, default text and sample values; `src/data/admin.ts` TEMPLATES come from it, `SEED_VERSION` b6-1).
- **Emails from templates:** every email is queued as `{ template, vars }` (`queueEmail(db, to, key, vars, now)` in `src/server/messages.ts`, `mail()` in commerce, `email()` in auth); the `email.send` job renders the saved template or the default (`src/server/templates.ts`); a template that is off, or lacks the email channel, is skipped and logged as `skipped`. The OTP SMS uses `account.otp`. Old jobs with a ready subject and text still send. Test helper `queuedEmails()` in `src/server/db/testing.ts`.
- **Admin server** (`src/server/admin/`, 34 route files under `src/app/api/admin/`, 22 tests in `admin.test.ts`): `people.ts` (block with sign-out everywhere, roles with a last-super-admin guard, enrol, extend, revoke, password reset, CSV import up to 2,000 rows with a 7-day set-password link, 360 view), `content.ts` (categories, stages, bundles, mentor profiles, site content, help, testimonials, resources with a stored file, certificates and name corrections), `platform.ts` (coupons, plans, templates with variable checks and a test send, leads, role permissions, settings by section under a lock), `lists.ts` (server search, filters, sort, paging and CSV for users, orders, refunds, certificates, leads, audit, deliveries), `reports.ts` (the six reports in SQL; a test proves they equal the prototype's on the sample data; the GST register uses each line's rate and the seller state stored on the order), `overview.ts` (dashboard figures by permission; `/api/admin/data` for the smaller screens), `handlers.ts`. Every action checks its permission on the server and writes an audit entry (tested route by route: visitors 401, learners 403). The support desk is paged with search.
- **API wrapper:** login and permission are checked before the JSON body is read (`src/server/api.ts`).
- **Browser (API mode):** `src/lib/services/admin.ts` calls `/api/admin/*`, then refreshes (`bumpLists()` reloads open lists, `refreshAdmin()` the public catalogue and admin data); `DataTable` has a `server` mode (`src/lib/api/lists.ts`: `useServerList`, `useAdminFetch`, CSV links); the dashboard, user 360 view and reports come from the server; `useDeskPage` pages the support desk; `/api/me` and login replies carry the live role table (menus follow role edits); `StudioData` loads `/api/admin/data` (`loadAdminData`, `useAdminExtras`); resources upload a real file; the template editor lists variables and warns that "off" means not sent.
- **Video on Mux** (`src/server/providers/mux.ts`, `src/server/video.ts`, `src/server/videoHandlers.ts`, 15 tests in `video.test.ts`): new `videos` table (migration `drizzle/0005_studio_video.sql`, with row-level security); `POST /api/studio/videos` gives a one-time direct-upload URL (the browser uploads straight to Mux); `/api/webhooks/mux` (signature over the raw body, 5-minute tolerance, de-duplicated in `webhook_events`) or the studio's status check (`GET /api/studio/videos`) marks it ready; signed playback only, 6-hour RS256 tokens from `/api/learn/lessons/[id]/playback` (preview for anyone, else live enrolment with locks, or the course's editors) and `/api/live/[id]/recording`; a replaced or removed video is deleted by the `video.delete` job; a ready video sets the lesson's real length and a curriculum save keeps it. `VIDEO_PROVIDER=mux` with `MUX_TOKEN_ID`, `MUX_TOKEN_SECRET`, `MUX_SIGNING_KEY_ID`, `MUX_SIGNING_KEY_PRIVATE`, `MUX_WEBHOOK_SECRET`; production without them has no uploads. Mock mode uploads to `/api/dev/video-upload/[id]` (development only) and plays in the stand-in player.
- **Video in the browser:** `VideoPlayer` (Mux Player, `@mux/mux-player-react` added, loaded only when a real video plays) in the lesson player, the course preview and the live session page (recordings); `VideoUpload` in the lesson editor and on the studio session page (real upload with progress, status polling, remove). Recording availability now follows the uploaded video (`endSession` no longer takes a flag).
- **Lesson files:** `lessons.file_id` and `file_name`; PDF and file lessons upload a file (4 MB, `POST /api/studio/lessons/[id]/file`) and learners download it with the lesson's access rules (`GET /api/learn/lessons/[id]/file`); removing the lesson removes the file.
- **Local API mode with data:** `PGLITE_SEED=sample` (development only, `src/instrumentation.ts`) loads the sample data into the in-memory database; documented in `docs/running-locally.md` and `.env.example`.
- Known gaps: in-app notifications, WhatsApp and SMS reminders still use built-in text (only emails and the OTP SMS use templates); the courses, bundles, coupons, help, testimonials and resources screens still list in the browser (small lists from `/api/admin/data` and the public data); the doubt monitor still shows the latest 300; Mux thumbnails, captions upload and chunked resumable uploads are not built (Mux Player shows Mux's own captions if added in Mux); the course cover image upload is not built; a lesson video's progress uses the length Mux reports, and older progress positions are kept as they were.

**Before B6:** Backend phases B0 to B5 (live and support) were built and tested. 337 unit and integration tests pass, lint and typecheck are clean, the production build passes (`npm run check`). B5 is committed in `a4a43ad`, B4 in `8e497df`, B3 in `11b35fd` (all pushed to `origin/develop`). Migration `0004_live_support` was applied to Supabase on 28 Nov 2026 (`npm run db:check` passes: 55 tables, row-level security on all, no public grants). Full browser suites run only once, at the end of B8; B5 was checked over HTTP in tests and on a real `next dev` server in API mode (sign-up, ticket, doubt with a file, support slice, file download rights, staff routes refused, job runner). Sample data is deliberately not loaded into Supabase.

B5 delivered: `src/server/live/` (sessions, mentoring, reminders, handlers; 23 integration tests in `live.test.ts`), `src/server/support/` (doubts, tickets, plan, handlers; 10 integration tests in `support.test.ts`), `src/server/messages.ts` (notifications, queued email, email preferences), `src/server/uploads.ts` (attachment forms and downloads), shared rules in `src/lib/support.ts` (3 unit tests), migration `drizzle/0004_live_support.sql` (doubt deadlines and file ids, booking file ids, mentor meeting link, `reminders_sent` with row-level security, deadline backfill, ticket counter, the two schedules).
- Live sessions: `/api/live/[id]/register` (guests and learners; public, logged-in or course-learner sessions; paid tickets go through checkout; guests rate limited 20 an hour per network, and become leads), waitlist with promotion on cancellation and when seats are added, `/api/live/registrations/[id]/cancel` (a paid ticket is cancelled by a refund request instead), `/api/live/[id]/feedback`. Join links only for seated registrants (`/api/me/support`), never in `/api/public`.
- Hosts and session managers: `/api/studio/live` (list, create), `/api/studio/live/[id]` (edit; a new time is emailed; a pasted https meeting link, D6), `/cancel` (everyone told, paid tickets refunded in full with credit notes), `/end` (recording flag), `/api/studio/registrations/[id]` (attendance). Instructors manage only sessions they host; audit entries for create, edit, cancel.
- Mentoring: `/api/mentoring/bookings` (form with up to 3 files; mentor row locked so a slot is never sold twice; Premium included session; member discount; otherwise an order holding the slot for 30 minutes), `/cancel` (refunded until 24 hours before; an unpaid one closes its order), `/reschedule` (twice, until 24 hours before), action items, file downloads. Mentor side: `/api/studio/mentoring` (bookings, learner names, own profile with the meeting link), `/availability` (hours, buffer, daily limit, prices, meeting link), `/api/studio/bookings/[id]/notes` and `/no-show` (after the start only). `/api/public` now carries `mentorBusy` (booked times, no names) so slot pickers hide taken times.
- Fixes to B4 fulfilment (`src/server/commerce/fulfil.ts`): a paid mentoring booking is confirmed under the mentor row lock and only if it is still ahead, the learner did not cancel it, and nobody else holds the time (a confirmed booking or a fresh unpaid hold); a paid session ticket gets a seat only if the session is not cancelled or over. Otherwise nothing is given and the payment is flagged for a refund. Cancelling a session also closes its unpaid ticket orders.
- A code review after the build found 2 bugs, both fixed with regression tests (checked to fail without the fix): a late mentoring payment could double-book a slot another learner held unpaid; paying for a ticket after its session was cancelled seated the learner with no refund.
- Doubts: `/api/doubts` (form with files; course access checked; general questions count against the monthly quota per IST month, locked per learner; deadline stored from the plan), replies, resolve, rate (not helpful reopens with a new deadline), files. Staff: `/api/studio/doubts` (instructors see general questions and their own courses; TAs, content managers and support see all), replies, take; `/api/admin/doubts/[id]/assign` (assign, escalate, audited).
- Tickets: `/api/tickets` (numbers from the gapless `ticket` counter, priority by category), replies, close. Support desk: `/api/admin/support` (latest 300 with internal notes and the team), `/api/admin/tickets/[id]` (assign, priority, status, audited), replies (learner told in the app and by email), internal notes (never sent to the learner).
- Jobs: `sessions.remind` (24 h and 1 h, sessions and bookings, learner and mentor, email by preference plus in-app, once per key in `reminders_sent`) and `doubts.sla` (escalates overdue waiting doubts once, audit, support told). Both tested with two runners at once.
- Browser (API mode): `loadMine()` also loads `/api/me/support`; `loadSupport()` refreshes just that; staff views (`loadStudioLive`, `loadMentorDesk`, `loadStaffDoubts`, `loadSupportDesk`, started by `StudioData`) are overlays laid on again after every catalogue refresh. Services for sessions, mentoring, doubts, tickets and the studio and admin support actions call the API. FilePicker keeps the real files; attachments show download links (`AttachmentList`); the session form and mentor availability have a meeting link field; pages say when a link is missing; deadlines use the stored `dueAt`; prototype "act as staff" panels are hidden in API mode.
- Decisions (in `docs/decisions.md`): pasted meeting links, reminders once by email and in-app, stored doubt deadlines and escalation, real attachments (4 MB in total), doubt scope, paid ticket cancellation by refund, late mentoring payments, billing details for mentoring orders.
- Known gaps: the admin "Sessions and mentors" page still saves mentor profiles in the browser and shows no bookings in API mode (B6); WhatsApp and SMS reminders wait for D5; sessions are not ended automatically (the host ends them; feedback opens once the end time passes); recordings play only with Mux (B6); session materials cannot be edited yet; doubt routing rules, canned replies and the public Q&A of resolved doubts are not built; mentoring orders reuse the last billing details (first-time buyers outside Maharashtra may get CGST and SGST instead of IGST); support lists are not paged (B6); the two new jobs, like the commerce ones, only run once something calls `/api/jobs/run` every minute (D1).

B4 delivered: `src/server/commerce/` (state, ledger, fulfil, orders, refunds, membership, documents, mine, handlers; 44 integration tests in `commerce.test.ts`), `src/server/providers/razorpay.ts` (3 tests), migration `drizzle/0003_commerce.sql` (order seller snapshot and kind, per-line GST rate, refund gateway fields, one subscription per user, and the two commerce schedules).
- Checkout: `/api/checkout/quote` (anyone; runs the shared `quote()` on server data; coupon details stay on the server; rate limited), `/api/checkout/orders` (verified email, billing rules shared with the form via `validateBilling` now in `src/lib/pricing.ts`, coupon row locked, unpaid orders hold a coupon use for 30 minutes, an older unpaid order for the same items is replaced, zero totals complete at once with no invoice).
- Paying: `/api/orders/[id]/pay` creates or reuses one gateway order; `/api/orders/[id]/verify` checks Razorpay's checkout signature and then asks the gateway before fulfilling; `/api/webhooks/razorpay` checks the signature on the raw body and stores the event id in the same transaction (repeats ignored); `/api/orders/[id]/refresh` is "Check payment status". The `orders.expire` job (every 2 minutes) reconciles unpaid orders with the gateway and expires them after 30 minutes. Fulfilment locks the order row, so it runs once; late payments are fulfilled, extra or useless ones are flagged `needs_refund`, wrong amounts are never fulfilled.
- Documents: invoice (`/api/orders/[id]/invoice`), credit note (`/api/refunds/[id]/credit-note`) and certificate (`/api/me/certificates/[id]/pdf`) PDFs with pdf-lib; invoice and credit note numbers from separate gapless counters; seller details stored with the order.
- Refunds: `/api/orders/[id]/refunds` (server-side eligibility with the shared `refundEligibility()`), finance decision `/api/admin/refunds/[id]/decide` (credit note, access revoked, audit, `payments.refund` job sends it to the gateway once).
- Memberships: activation gives membership enrolments for every published course; `/api/me/membership` turns auto-renewal off or on; the `memberships.renew` job (hourly) creates the renewal order, 3 days of grace, expiry with progress kept, and grants newly published courses; paying in grace continues with no gap.
- Finance: `/api/admin/commerce` (latest 300 orders and refunds, memberships, payments needing a refund), reconcile now, resend invoice, offline payment, grant and cancel membership; all permission-checked and audited.
- Browser (API mode): `loadMine()` also loads `/api/me/commerce` (orders, refunds, subscriptions, server refund checks, tax and refund settings); cart and checkout show the server's quote (`src/lib/useQuote.ts`); `PayModal` opens Razorpay Checkout when the server uses Razorpay, or the three test outcomes with the mock gateway (`/api/dev/payments/[id]`, not in production); invoice and certificate pages download the PDFs; prototype finance and billing-simulation panels are hidden; finance admin services call the API and `StudioData` loads finance data for `order.view`.
- Free enrolment now creates a zero order (shows in order history, no invoice).
- A code review after the build found 7 bugs, all fixed with regression tests: re-buying a course after its access ran out granted nothing; a buyer's own unpaid orders did not hold coupon uses (limits could be passed); a replaced order and its replacement both paid were not flagged; the mock gateway would have accepted forged webhooks in production (payments are now off there without Razorpay); two refund requests at once could both be approved; a gateway refund could be sent twice after a lost reply; a Razorpay script failure left checkout silent.
- Decisions (in `docs/decisions.md`): renewal by payment link (no card mandate yet), coupon holds, flagged payments, number series (CA to confirm), Latin-only PDFs, `PAYMENT_PROVIDER`, refunds by job, B5/B6 notes.
- Known gaps: mentoring bookings and session tickets were still created in the browser (fixed in B5); finance lists are not paged (B6); PDFs drop non-Latin characters; live Razorpay keys, the webhook and auto-capture need setting in the Razorpay dashboard (D7); the two commerce jobs only run once something calls `/api/jobs/run` every minute (scheduler not set up yet, D1).

B3 delivered: `src/server/learning/` (service, handlers, 18 integration tests) and `src/server/studio/grading.ts`.
- Learner: "my learning" slice at `/api/me/learning` (enrolments, progress, attempts, submissions, own reviews, certificates, announcements, notifications, quizzes without answers, lesson text and links, enrolled courses that are not public). Free enrolment (`/api/learn/enrol`), progress and resume, completion at 90% for video, manual completion, quiz marking on the server (answers come back only in the submit reply), assignment submit as a multipart form with the file kept in PostgreSQL (`/api/submissions/[id]/file` for the learner and graders), reviews with the course rating recomputed, completion and certificate issue (course and learning path; one per course enforced by the database; notification plus queued email), one-time name correction request, public verification `/api/certificates/[no]`, mark notifications read.
- Access: every lesson change needs a live enrolment (expired and revoked do not count), and drip and sequential locks are checked on the server. The public catalogue no longer carries lesson text or links except for preview lessons.
- Studio: grading queue data (`/api/studio/grading`), grade or ask for a revision (`/api/studio/submissions/[id]/grade`), announcements (`/api/studio/courses/[id]/announcements`). Instructors grade only courses they teach; content managers and TAs grade all.
- Browser: `loadMine()` in `src/lib/api/client.ts` runs after login and session check and keeps other people's rows (grading views); learning, certificate, notification, studio grading and announcement services call the API in API mode; the verify page asks the server.
- Moved out of B3 (see `docs/decisions.md`): doubts go to B5, the certificate PDF goes to B4 with invoice PDFs, and paid enrolment comes with B4 orders. In API mode the certificate is still "print to PDF" and lesson doubts are not saved.

B2 delivered: public snapshot from the database (`src/server/catalogue/`, `/api/public`, 60 s cache with ETag, cleared on every studio change), search (`/api/search`, full-text plus trigram), resource downloads with access checks, server-rendered SEO for course, bundle and live pages plus `sitemap.ts` and `robots.ts`, and studio authoring (`src/server/studio/`, `/api/studio/*`: list, create, details, curriculum that keeps progress by lesson id, review workflow with audit and notifications, quiz and assignment builders). Shared validation rules in `src/lib/studioRules.ts` run in the browser and on the server. In API mode the studio and admin layouts load the editable courses (`StudioData`), and studio services call the API, then refresh the catalogue quietly.

**Backend (Step 2) plan:** drafted in [`docs/backend-plan.md`](backend-plan.md). It needs the founder's decisions D1 to D10 before phase B0 starts. Suggested order: finish Round 8 first.

**Name change (28 Nov 2026): the product is now ShodhCoach, not One Academy.** The repo folder and GitHub repo are still `one-academy`. Old order, invoice and certificate numbers use the `SC-` prefix; saved browser data was reset (`SEED_VERSION` r4-2).

**Step 1: the full frontend with no backend, in Next.js. Rounds 0 to 7 are done (through the admin back office). Next: Round 8 (polish, accessibility, journeys, founder walkthrough).**

The stack changed on 28 Nov 2026 to **Next.js + PostgreSQL only** (BRD v2.0, `docs/brd-v2.txt`). The old Python/FastAPI and React/Vite code is removed. Scope chosen by the founder: **P1 screens for every portal**, as a **working prototype** (sample data saved in the browser), old code **removed without a tag**.

First steps of the next session:

1. Read this file, then `docs/frontend-plan.md` (architecture, conventions, the screen inventory by round).
2. `git status`: expect a large set of uncommitted changes (see below). Ask the founder before committing.
3. `npm install` if `node_modules` is missing, then `npm run dev` (http://localhost:3000).
4. Start **Round 8** from the plan, in order. Tick items in `docs/frontend-plan.md` as they ship.
5. Before finishing any round: `npm run check` and `npm run e2e`.

## What Round 0 delivered

- Next.js 16 app at the repo root: Tailwind tokens, the ported accessible UI library, domain types, sample data (23 courses, 6 bundles, 10 sessions, 4 mentors, 18 resources, 12 staff and demo accounts plus 24 learners, plans, coupons, starting orders and progress for Priya and Rajesh).
- The "database" (`src/lib/store.ts`: saved in the browser, synced across tabs), hooks, selectors, permissions, and an auth service with sign-up, login, email verification, password reset, mobile OTP, mock Google sign-in and policy consent.
- Layouts and guards for the public site, auth pages, learner app, instructor studio and admin, with permission-filtered menus.
- Demo panel (gear button): switch account, reset data, mock mailbox at `/dev/mailbox`.
- Pages: home, login (with demo accounts), sign-up, 404, placeholders for dashboard, studio and admin.
- Checks: lint and typecheck clean, 42 unit tests (17 auth service, 25 colour contrast), browser smoke test with 17 checks (`e2e/smoke.mjs`), production build passes, CI workflow rewritten for Node.

## What Round 1 delivered

- All public pages in the plan, under `src/app/(public)/(site)/` (shared centred container; the home page keeps its own layout): roadmap, catalogue (URL-synced filters, typo-tolerant search across courses, bundles, sessions and instructors, mobile filter drawer), course page (syllabus, preview modal with `MockVideo`, reviews, sale countdown, bundle links), bundles, pricing (monthly/yearly toggle), live list and detail (guest registration, waitlist, cancel, add to calendar), instructors, mentors (next 14 days of slots), about, contact (general and institutional), FAQ, legal (draft text marked pending legal review, `src/data/legal.ts`), help centre, resources (access rules, download), certificate check, and a basic cart.
- Helpers: `src/lib/search.ts`, `slots.ts`, `calendar.ts`, services `sessions.ts` and `resources.ts`, `Countdown`, `MockVideo` (reused in Round 3). New seed collections: reviews, session registrations, certificates (`SEED_VERSION` is `r1-1`).
- Placeholder pages (`PlaceholderPage`) exist for every later route so no link 404s. Each states its round.
- Checks: lint and typecheck clean, 53 unit tests, build passes, browser smoke test now 40+ checks including Round 1 journeys.
- Known gaps for later rounds: cart has no coupons or GST (Round 4); `isMember` always returns false (Round 4); `/mentoring/book/[id]` is a placeholder that receives `?start=&d=` (Round 5); live "Join now" and recordings link nowhere real until Rounds 3 and 5.

## What Round 2 delivered

- Auth pages: `/forgot-password`, `/reset-password`, `/verify-email` (token or resend), `/login/otp`, `/login/google` (mock account chooser; a new Google user goes to consent first).
- Onboarding: `/onboarding/consent` and the four-step `/onboarding` questionnaire (the PhD status sets the starting stage). Both sit under `src/app/onboarding/` with a login-only guard.
- Learner area: `/dashboard` (resume card, my courses with progress, upcoming sessions, recommended for the stage), `/my-roadmap` (current stage, change stage), `/notifications` (filters, mark read), `/account` (profile, security, notification preferences, privacy: data download, deletion request with 30-day cancel, grievance officer), unverified-email banner in the shell.
- Service `src/lib/services/account.ts` with 6 unit tests. `User` gained `timeZone` and `deletionRequestedAt`.
- Checks: lint and typecheck clean, 59 unit tests, build passes, browser smoke test passes (new Round 2 journeys: password reset, Google sign-up through onboarding, dashboard, roadmap, notifications, account, 360px).
- Known gaps: the chosen time zone is stored but only `<DateTime>` would use it (most pages still show IST); "Open doubts" on the dashboard is a fixed 0 until Round 5; the resume and course links go to `/learn/[slug]`, which Round 3 builds.
- If `npm run check` fails with errors in `.next/dev/types` after adding a route, delete `.next/dev/types` and rerun (stale generated types from the dev server).

## What Round 3 delivered

- Player at `/learn/[slug]/[lesson]` (`/learn/[slug]` jumps to the next lesson): mock video with speed, captions, resume position, keyboard shortcuts and auto-complete at 90%; text, PDF, file, live and link lessons with manual "mark complete"; outline sidebar (drawer on phones) with done and lock states; previous and next; drip and sequential locks; resources tab; per-lesson doubt thread; review tab.
- Quiz taking with marked results and explanations (pass mark 60%, unlimited retakes), assignment submit with file checks, graded feedback view (seeded for lessons Priya has finished), reviews (one per learner, editable, needs 25% progress, updates the course rating), completion and automatic certificate issue (one per course, with notification and mock email).
- Data: `quizzes`, `quizAttempts`, `assignments`, `submissions`, `doubts` collections; every quiz lesson has the same three sample questions and every assignment the same brief (`src/data/assessments.ts`); cohort and hybrid courses are `sequential`, cohort lessons drip 7 days per section. `SEED_VERSION` is `r3-1`.
- Code: `src/lib/learning.ts` (locks, certificate numbers), `src/lib/services/learning.ts` (13 tests), `src/lib/useNow.ts`, `src/components/learning/*`.
- Checks: lint and typecheck clean, 72 unit tests, build passes, browser smoke test passes with new Round 3 journeys.
- Known gaps: staff replies to doubts, grading and review replies arrive with the studio (Round 6); `/doubts` list is Round 5; `/certificates` page is Round 4 (certificates are already issued); no real video or PDF, as planned for the prototype.

## What Round 4 delivered

- Cart (`/cart`) with coupon, de-duplication (owned courses, courses inside a bundle in the cart) and GST included; "Buy now" goes to `/checkout?buy=course:ID` and skips the cart; free courses enrol at once with no form (`enrolFree`).
- Checkout (`/checkout`): billing details with state (decides CGST+SGST or IGST) and optional GSTIN check, terms, coupon, mock payment window with three outcomes (success, declined card that can be retried, pending that completes on "Check payment status"), `/checkout/[orderNo]/status`. A zero total completes with no payment and no invoice. Unverified email cannot buy. Coupon rules are checked when the order is created.
- Orders (`/orders`, `/orders/[orderNo]`), GST tax invoice (`/orders/[orderNo]/invoice`, print to PDF), refund request with automatic eligibility (courses and bundles: 7 days and under 20% done; session tickets: until 24 h before; memberships: 48 h), a "Prototype: act as finance" approve or reject panel (the real screen is Round 7) that revokes access and issues a credit note.
- Membership (`/membership`, also `?plan=&billing=` from the pricing page): subscribe through checkout, auto-renewal on or off, past-due with 3 days of grace, expiry that locks membership courses but keeps progress, "Prototype: simulate billing events". Members get every published course through `membership` enrolments; `isEnrolmentLive` (expiry-aware) replaces the old status-only check everywhere.
- Certificates (`/certificates`, `/certificates/[no]`): list, certificate with QR to `/verify`, print to PDF, Add to LinkedIn, one-time name correction request (approve in Round 7). Learning-path certificates are issued when every course of a bought path is completed.
- Code: `src/lib/pricing.ts` (GST split, coupons, quote, refund eligibility; 12 tests), services `orders.ts`, `refunds.ts`, `membership.ts`, `certificates.ts` (13 tests), `src/components/commerce/*`. New collections `refunds`, `subscriptions`; `SEED_VERSION` is `r4-1`; Rajesh has a seeded Pro subscription.
- Checks: lint and typecheck clean, 97 unit tests, build passes, browser smoke test passes with the new journeys.
- Known gaps: seller legal name, GSTIN and SAC on invoices are placeholders in `src/config/site.ts` until the CA confirms; pending orders never auto-expire (30 min in the matrix); no WhatsApp confirmation; mentoring and review credits in the cart arrive with Round 5; invoice "download" is print to PDF.

## What Round 5 delivered

- `/sessions`: my live sessions as list, week or month calendar, in the learner's time zone (set in Account; `AppShell` now provides it to `<DateTime>`), join window (15 min before), Add to calendar (.ics and Google), recordings, and post-session feedback (rating and comment, editable).
- Mentoring: `/mentors/[id]` shows slots with taken ones removed; `/mentoring/book/[id]` takes an agenda, attachments, an academic-integrity confirmation, member discount (Pro 10%, Premium 20%) or the Premium included session (1 a month), then payment through the order system (a booking is held for 30 minutes while unpaid). `/mentoring` has upcoming, past and cancelled; reschedule (2 times, until 24 h before), cancel (free until 24 h before, refunded automatically with a credit note; later is not refunded), mentor notes and action items the learner can tick.
- `/doubts`, `/doubts/new`, `/doubts/[id]`: attachments (checked), related course and lesson, status flow (open, in progress, answered, resolved, reopened), rate the answer (helpful resolves it, not helpful reopens), monthly quota for general questions by plan (none 3, Basic 5, Pro 15, Premium 50; course questions unlimited) and answer targets (48 h, 24 h for Pro and Premium). Lesson doubts from Round 3 use the same service.
- `/tickets`, `/tickets/new`, `/tickets/[ticketNo]`: categories with automatic priority, thread, reply, close, "waiting for you" state.
- Prototype controls stand in for staff until Rounds 6 and 7: "reply as the instructor" on a doubt, "reply as support" on a ticket, "act as the mentor" to add notes after a session. Their services (`staffReplyDoubt`, `staffReplyTicket`, `addSessionNotes`) are what the studio and admin screens will call.
- Code: `services/doubts.ts`, `mentoring.ts`, `tickets.ts` (doubts moved out of `learning.ts`), `submitSessionFeedback` in `sessions.ts`, refunds refactored with `autoRefundInDraft`, `mentoring` is now an order item type. New collections `bookings`, `tickets`, `sessionFeedback`; `Doubt` gained title, category, attachments, rating and more statuses. `SEED_VERSION` is `r5-1`. 13 new tests (110 total).
- Checks: lint and typecheck clean, 110 unit tests, build passes, browser smoke test passes with the new journeys.
- Known gaps: reminders (24 h, 1 h) are not simulated; no WhatsApp; the doubt SLA is displayed but nothing escalates; doubt routing to a specific instructor and the public Q&A of resolved doubts (FR-SUP-06, 07) are not built; the mentor's side (availability, notes screen) arrives with the studio in Round 6; mentoring in the cart (several items at once) is not supported, booking is one session at a time.

## What Round 6 delivered

- Studio at `/studio` (menus filtered by permission): overview with insights per course (learners, completion, progress, quiz average, rating, sales), course editor (details, drag-and-drop curriculum with Up/Down buttons, lesson editor with mock video upload, pricing and sales, media and SEO, quizzes and assignments, review and publish), quiz builder with CSV import and export, assignment builder with rubric, live sessions (create, edit, cancel with refunds, registrations, attendance, recording, CSV), doubt inbox with SLA and overdue, grading queue with rubric and revision requests, gradebook with CSV export, announcements (notify enrolled learners, shown in the player), mentoring availability and session notes.
- Roles: instructors edit only their own courses; content manager and super admin edit all and approve or send back courses in review; TA sees doubts and grading only; mentors see mentoring. Preview as a learner works on drafts via `?preview=1`.
- New demo accounts: Vikram (instructor) and Rahul (teaching assistant). `SEED_VERSION` is `r6-1`. New service `services/studio.ts`, helpers `lib/studio.ts`, 20 new tests (130 total), new `announcements` collection.
- Known gaps: the admin course review queue and bulk tools are Round 7 (the review actions already work in the editor for content managers); no real video, cover image or file upload; course changes to published courses go live at once with no re-review; doubt routing rules and canned replies are not built.
- Lesson: an `overflow-x-auto` wrapper must be `relative` if it contains `sr-only` text, or the hidden text widens the page on phones.

## What Round 7 delivered

- Admin at `/admin`, menus filtered by permission: dashboard (30-day numbers, what needs a decision, recent activity); users (search, filters, CSV import and export, 360 view with enrol, extend, revoke, block, roles, password reset); courses (approval queue, pricing and access, categories, stages); bundles editor; sessions and mentors; site content (hero, banner, home sections, menu, pages, FAQs, help articles, testimonials, SEO); resource library; certificates (issued list, revoke and reinstate, name corrections, criteria and signature); orders (resend invoice, reconcile, offline payment); refunds queue; coupons; membership plans and subscribers; support tickets (assign, priority, canned replies, internal notes); doubt monitor (SLA, assign, escalate); notification templates and delivery log; reports (sales, GST, learners, courses, live, support, with date range and CSV); leads; roles and permissions matrix; settings (branding, tax, refund policy, integrations, maintenance mode); audit log.
- Settings now drive the app: the refund policy, invoice seller details and tax rate, certificate signatory and completion percentage, home headline and sections, banner, header menu, FAQs, legal pages and maintenance mode all read from state. Role permissions are editable and apply at once.
- Every admin change checks a permission and writes an audit entry (`src/lib/services/admin.ts`, 12 tests). Reports are pure functions (`src/lib/reports.ts`, 3 tests). Shared `DataTable` and `AdminPage` components. 152 unit tests. `SEED_VERSION` is `r7-1`.
- Known gaps: notification templates are stored and testable but the app's own emails still use their built-in text; custom roles (new role names) are not supported, only editing the eight built-in ones; payment gateway, Mux, email and Google settings are display-only; resource and image uploads are mocked.

## Update SOP: do this whenever work stops

**This is mandatory.** The next session starts with no memory, so this file is the only handover. Update it **before** your final message whenever you stop, pause or hand back work. Don't wait to be asked.

**When it applies**

- the user says stop, wait, pause or "that's enough for now"
- you finish a module, or reach a natural stopping point in one
- you are about to end a turn with work still unfinished
- you finish a checklist step, or any step that took a long time (update as you go, not only at the end, because a plan usage limit can end a session without warning)

**Steps**

1. **Check the facts first; never write from memory.** Run `git status` and `git log --oneline -5`; run `make lint` and `make test` if code changed (or note "not run"); run `cd api && uv run alembic current` if migrations changed; check which servers are running (`pgrep -fl "uvicorn|vite"`).
2. **Update the "Resume here" block:** the current task, how far along it is, and the first thing to do next.
3. **Update the module status table:** change the status and note the commit for anything finished.
4. **Update the current module's detail:** the file-by-file table (written / tested / committed), then tick off or delete finished checklist items and add any new ones. Keep the checklist ordered so item 1 is always the next action.
5. **Record decisions:** add new ones to the decisions table, marked **built** (in the code) or **planned** (still to implement). Deviations from the module guide always go here, with the reason.
6. **State honestly what is untested or uncommitted.** Never write "done" for code that hasn't been run. If a check couldn't be run, say which one and why.
7. **Update environment notes and open items:** running servers, database migration state, anything waiting on the founder (accounts, keys, approvals, decisions).
8. **Set "Last updated"** to today's date.
9. **Commit rule:** commits still happen only when the founder asks (see CLAUDE.md). Say plainly in the file and in your final message what is uncommitted, and offer to commit.
10. **Tell the founder in one line** that this file was updated and what the first step is when work resumes.

If this file and the code disagree, trust the code and fix the file.

## Round status

| Round | Scope | Status |
|---|---|---|
| 0 | foundation, home, login, sign-up, guards | **done** |
| 1 | public site (roadmap, catalogue, course page, bundles, pricing, live, instructors, mentors, about, contact, FAQ, legal, help, resources, certificate check) | **done** |
| 2 | accounts, onboarding, learner home, account settings, notifications | **done** |
| 3 | course player, quizzes, assignments, reviews | **done** |
| 4 | cart, checkout, orders, invoices, refunds, memberships, certificates | **done** |
| 5 | my sessions, mentoring, doubts, tickets | **done** |
| 6 | instructor studio | **done** |
| 7 | admin back office | **done** |
| 8 | polish, accessibility, journeys, founder walkthrough | not started |

Rounds are sized for roughly one to two Pro sessions each; rounds 6 and 7 are the largest.

## Uncommitted work

The course flow redesign is on `feature/course-flow-redesign` (not merged into `develop`, so not deployed). Resend is `c2b400e`. B7a is `ccef4d4` (pushed; no migration). B6 is `0a45c54`, B5 `a4a43ad`, B4 `8e497df`, B3 `11b35fd`, B1 and B2 `a944652`, all pushed to `origin/develop`; migrations 0000 to 0005 are applied to Supabase.

## Recovering the old code

The old Python and React code is in git history, not deleted from it. `b885c74` has the identity-module backend (`api/`), and `57398f1` is the last commit that still has `web/`. Example: `git show b885c74:api/app/modules/identity/service.py`. The old module 02 service holds useful business rules (lockout, concurrent sessions, reset tokens) for Step 2.

## Stale docs (written for the old stack)

`docs/timeline.md`, `docs/modules/` (28 guides), `docs/shodhcoach-plan.html`, `docs/architecture.svg`, and the whole `infra/` folder (Docker Compose with Redis and MinIO, staging setup). The Markdown ones carry a STALE banner. Rewrite them for Step 2 (backend). Their requirements and business rules are still valid.

## Environment notes

- A dev server may still be running on port 3000 (`pgrep -fl next`). Stop it with `pkill -f "next dev"`.
- `AGENTS.md` at the repo root is generated by `next dev` (a framework note about breaking changes). Leave it; committing it keeps the tree clean.
- `npm run e2e` needs Chrome; the helper packages for it are dev dependencies in `package.json`.

## Open items waiting on the founder

- **Mux (B6): set up on 28 Nov.** Production environment `4k49p9`: signing key and webhook created (webhook to `https://www.shodhcoach.com/api/webhooks/mux`); the values are in `.env.local` and in Vercel (Production only: `VIDEO_PROVIDER`, `APP_URL=https://www.shodhcoach.com`, the five `MUX_*`, secrets marked sensitive). Still to do by the founder: revoke the first Mux token and replace the current one, since both were pasted in chat (new token: Mux Video and System, Read and Write; update `.env.local` and Vercel; the signing key and webhook keep working). The Vercel project has **no other variables yet** (no database, no `NEXT_PUBLIC_MODE=api`, no `SESSION_SECRET` or `CRON_SECRET`), so production still runs the demo and `/api/health` answers 503; video only works once those are set and B6 is deployed. Preview deployments have no Mux values on purpose (they should use a staging Mux environment). Vercel suggests turning on 2FA for the account. This folder is now linked to the Vercel project (`.vercel/`, git-ignored; the CLI also added `.env*` to `.gitignore`, with `!.env.example` added back).
- **Templates (B6):** switching a template off stops that email completely, including email verification and password reset (founder's choice); the editor warns about it.
- **Secrets pasted in chat (28 Nov):** reset the Singapore database password (update `DB_PASSWORD` and `DATABASE_URL` in `.env.local` and `DATABASE_URL` in Vercel), the Resend API key and the first Mux token. Delete the old Tokyo Supabase project.
- **Launch (B7b):** everything in `docs/go-live.md` sections 1 and 2. In short: email DNS (Resend domain verification), OTP decision, production settings in Vercel, `npm run db:schedule -- --apply`, first super admin (`npm run db:admin`), seller tax details and CA sign-off, Razorpay live, Supabase plan with PITR and our own dump plus the restore drill, domain, Google OAuth client, uptime monitor, Vercel Analytics switched on, staging project and load test.
- **Scheduler (D1, decided: pg_cron):** run `npm run db:schedule -- --apply` once production has `CRON_SECRET` and `NEXT_PUBLIC_MODE=api`.
- **Mentors (B5, D6):** each mentor adds a meeting link under Studio, Mentoring, Availability; hosts paste a link on each live session.
- **Razorpay (B4):** test keys for staging (`PAYMENT_PROVIDER=razorpay`, `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`), auto-capture on, the webhook URL and events in `docs/qa/payment-matrix.md`; KYC for live keys (D7). Then run the manual matrix on staging.
- **CA (B4):** confirm the invoice and credit note number series (continuous, or restart each April), the invoice layout, SAC and seller details.

- **BRD v2.0 deviations to acknowledge** (`docs/brd-v2.txt` Section 27): no malware scanning, 25 MB file limit, scaling add-ons later. Also Q-16 (file rules) and Q-17 (hosting target).
- **Commit** the Step 1 work (see above).
- **`infra/`:** delete it now or keep it until Step 2.
- **Telegram bot** `@Oneacademy_foreman_bot`: delete via @BotFather (`/deletebot`); its token appeared in chat.
- **Stale git branches** `module/00-foundation`, `module/01-frontend-shell`: safe to delete.
- **Earlier proposals not yet approved:** (1) a CLAUDE.md rule to search the BRD instead of reading it whole (now `docs/brd-v2.txt`); (2) a rule to load the `/claude-api` skill only when needed.
- **Pending decisions** in `docs/decisions.md`: production database single-AZ vs Multi-AZ (now part of Q-17), GST/SAC treatment (CA).
