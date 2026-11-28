# Frontend plan (Step 1: the full app with no backend)

**Goal.** A complete, clickable ShodhCoach built in Next.js, running on sample data kept in the browser, so the founders can walk through every P1 journey before any backend exists. Step 2 (later) replaces the sample-data layer with a real API and PostgreSQL; the screens do not change.

**Scope.** Every **P1** screen of the public site, the auth flows, the learner app, the instructor studio and the admin back office (BRD v2.0, `docs/brd-v2.txt`). P2 and P3 screens (community, institution portal, AI tutor, blog, affiliates and so on) are out of scope for this step.

**Behaviour.** A working prototype: sign-up, login, cart, mock payment, enrolment, lesson progress, quizzes, certificates, bookings and admin edits all really work and persist in the browser (localStorage). A reset button restores the sample data. No real email, SMS, payment or video.

## Architecture

| Piece | Where | Notes |
|---|---|---|
| Framework | Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS 4 | one app at the repo root; `src/` holds everything |
| Routes | `src/app/` | route groups: `(public)`, `(auth)`, `(app)` learner; plus `studio/`, `admin/`, `dev/` |
| Design system | `src/components/ui/`, `src/styles/tokens.css` | accessible components (WCAG AA tested); one accent colour |
| Layout parts | `src/components/layout/` | headers, footer, shells, route guard, demo panel |
| Domain types | `src/lib/types.ts` | the contract the real API will implement |
| Sample data | `src/data/` | stages, 23 courses, 6 bundles, sessions, mentors, resources, people, plans, coupons, starting orders |
| The "database" | `src/lib/store.ts` | one state object, saved to localStorage, synced across tabs |
| Reading data | `src/lib/hooks.ts` | `useAppState(selector)`, `useCurrentUser()`, `useHydrated()` |
| Changing data | `src/lib/services/*.ts` | async functions with fake latency; the **only** code that calls `mutate()` |
| Pure helpers | `src/lib/selectors.ts`, `format.ts`, `password.ts`, `permissions.ts` | |
| Navigation + guards | `src/config/navigation.ts`, `RequireAuth` | permission-filtered menus; role guards |

**How the backend replaces it later.** Components call services; services read and write the store. In Step 2 each service function becomes a `fetch` to a `/api` route handler backed by Drizzle and PostgreSQL, and the store disappears. Keep every mutation inside a service so this stays a swap.

## Conventions (follow these in every screen)

1. **Pages are client components** (`"use client"`) because they read the store. Set the tab title with `<PageTitle>`.
2. **Selectors must return existing references** (`s.courses`, not `s.courses.filter(...)`). Derive lists with `useMemo` around the result, or React loops.
3. **Mutate only in `src/lib/services/`.** Components never call `mutate()` directly (the cart helpers in `src/lib/cart.ts` are the one existing exception; move them into a service if they grow).
4. **Money is integer paise.** Format with `formatPaise` or `<Price>`. GST rate is stored in basis points; prices are GST-inclusive.
5. **Dates** are ISO UTC strings, formatted with `formatDateTime` (default IST).
6. **Forms** use react-hook-form with a zod schema and the `FormField` + ui field components. Show errors from services with `errorMessage()`.
7. **Guards:** learner pages sit under `(app)` (needs login and onboarding). Studio needs `canUseStudio`, admin needs `isStaff`; menus filter by permission (`src/lib/permissions.ts`).
8. **Seed changes:** bump `SEED_VERSION` in `src/data/seed.ts` whenever seed data changes in a way that should reset browsers' saved data. New collections are filled from the seed automatically.
9. **Accessibility:** every control keyboard-reachable with a visible focus ring, 44px tap targets, labels on every field, no colour-only status, works at 360px. Run `npm run e2e` before finishing a round.
10. **No i18n layer yet** (strings are inline English). Add one when Hindi is scheduled (BRD NFR-15, P3).
11. **No secrets, no real network calls.** Plain-text demo passwords are fine here and must never be copied to the real backend.

## Demo accounts

Password for all: `Demo@12345`. Pick one under "Prototype: sign in as a demo account" on the login page, or switch from the gear button at the bottom-left of any page.

| Type | Account | Email | Lands on |
|---|---|---|---|
| Learner | Priya, Year 1 PhD (courses, certificate, doubts) | priya@demo.shodhcoach.in | /dashboard |
| Learner | Rajesh, part-time, Pro member | rajesh@demo.shodhcoach.in | /dashboard |
| Learner | Divya, Premium member (all courses, included mentoring) | divya@demo.shodhcoach.in | /dashboard |
| Learner | Arjun, new and unverified (shows onboarding and the verify banner) | arjun@demo.shodhcoach.in | /onboarding |
| Learner | Blocked account (login shows the blocked error) | blocked@demo.shodhcoach.in | none |
| Instructor and mentor | Dr. Ananya Rao, lead | ananya@demo.shodhcoach.in | /studio |
| Instructor and mentor | Prof. Vikram Sethi | vikram@demo.shodhcoach.in | /studio |
| Mentor only | Dr. Kavita Nair | kavita@demo.shodhcoach.in | /studio |
| Teaching assistant | Rahul Menon | rahul.ta@demo.shodhcoach.in | /studio |
| Content manager | | content@demo.shodhcoach.in | /admin |
| Support agent | | support@demo.shodhcoach.in | /admin |
| Finance manager | | finance@demo.shodhcoach.in | /admin |
| Super admin | | admin@demo.shodhcoach.in | /admin |

Mobile OTP login works for Priya (9820012345), Rajesh (9811098765) and Divya (9830011122); the code appears in the mock mailbox (`/dev/mailbox`).

## Build rounds and screen inventory

Tick items as they ship (`[x]`). BRD IDs show what each screen covers.

### Round 0: foundation (done)
- [x] Next.js app, Tailwind tokens, ported UI library, types, sample data, store, services, hooks
- [x] Layouts: public, auth, learner, studio, admin; route guard; permission-filtered menus
- [x] Demo panel (switch account, reset data, mock mailbox) and `/dev/mailbox`
- [x] Home (FR-WEB-01), login with demo accounts (FR-AUTH-01), sign-up with consents (FR-AUTH-06), 404
- [x] Checks: lint, typecheck, 42 unit tests (auth service, contrast), browser smoke test (`npm run e2e`)

### Round 1: public site
- [x] `/roadmap` PhD stages with courses, bundles, sessions, resources per stage (FR-ROAD-01..03)
- [x] `/courses` catalogue: filters (stage, topic, tool, level, format, price, rating), sort, search with typo tolerance, pagination (FR-CAT-01..04)
- [x] `/courses/[slug]` course page: promo, outcomes, syllabus with preview lessons, instructors, FAQs, reviews, sale countdown, related, buy/add to cart, "included in bundle" (FR-CAT-05, 06; FR-PRO-02)
- [x] `/bundles`, `/bundles/[slug]` (FR-WEB-03, FR-BUN-02, 04)
- [x] `/pricing` courses vs bundles vs memberships (FR-WEB-04)
- [x] `/live`, `/live/[slug]` sessions list and detail, free webinar registration for guests (FR-WEB-07, FR-LIVE-04, 05)
- [x] `/instructors`, `/instructors/[id]` (FR-WEB-05)
- [x] `/mentors`, `/mentors/[id]` profile and availability preview (FR-SUP-12)
- [x] `/about`, `/contact` with institutional enquiry, `/faq` (FR-WEB-05, 11)
- [x] `/legal/[page]` terms, privacy, refund, academic integrity, cookies (FR-WEB-06)
- [x] `/help`, `/help/[slug]` searchable help centre (FR-SUP-20)
- [x] `/resources` library with filters and access rules (FR-RES-01..03)
- [x] `/verify/[certificateNo]` public certificate check (FR-CERT-03)

### Round 2: accounts, onboarding, learner home
- [x] `/verify-email`, `/forgot-password`, `/reset-password` (FR-AUTH-01, 05)
- [x] `/login/otp` mobile OTP, `/login/google` mock account chooser (FR-AUTH-02, 03)
- [x] `/onboarding/consent` for new Google users (FR-AUTH-06)
- [x] `/onboarding` four-step questionnaire (FR-PROF-01)
- [x] `/dashboard` My Learning: progress, next step, upcoming sessions, open doubts (FR-PROF-06)
- [x] `/my-roadmap` personal roadmap with progress, change stage (FR-ROAD-03, FR-PROF-03)
- [x] `/account` profile, security (password, sessions, log out everywhere), notification preferences, privacy (data export, deletion request, grievance officer) (FR-AUTH-07, 08, 10, 11)
- [x] `/notifications` and bell (FR-NOT-01)
- [x] Unverified-email banner with resend

### Round 3: learning
- [x] `/learn/[course]/[lesson]` player: mock video (speed, captions, resume, shortcuts), text, PDF, file, quiz, assignment, live, link lessons; sidebar; auto-complete at 90%; previous and next; drip and prerequisite locks (FR-CRS-02..10, 14, 15, 17, 20)
- [x] Quiz taking and results (FR-ASM-01, 03)
- [x] Assignment submit and feedback view (FR-ASM-04, 05)
- [x] Lesson resources and downloads (FR-CRS-09)
- [x] Lesson-level doubt thread (FR-CRS-10)
- [x] Course reviews: write, edit, one per learner (FR-REV-01..03)
- [x] Completion criteria and automatic certificate issue (FR-CERT-01)

### Round 4: commerce and credentials
- [x] `/cart` with coupons and GST breakdown (FR-PAY-01, 02; FR-PRO-01)
- [x] `/checkout` billing details with state and optional GSTIN, mock payment (success, failure, pending), `/checkout/[orderNo]/status` (FR-PAY-02, 03, 06, 07)
- [x] Instant enrolment, free courses, bundle de-duplication (FR-BUN-07)
- [x] `/orders`, `/orders/[orderNo]`, GST invoice view (FR-PAY-08, FR-REF-05)
- [x] Refund request with automatic eligibility check (FR-REF-01..04)
- [x] `/membership` plans, subscribe, manage, cancel, renewal states (FR-SUB-01..04, 08)
- [x] `/certificates` list and certificate view with QR and verification (FR-CERT-02..06)

### Round 5: live, mentoring, support
- [x] `/sessions` my sessions: month, week, list; add to calendar; join window; recordings; feedback (FR-LIVE-06..09, 13, 17)
- [x] `/mentoring`, booking flow with slot picker, integrity notice, payment or credits, notes and action items (FR-SUP-14..17)
- [x] `/doubts` list, new doubt with attachments, thread, rate, resolve, quota (FR-SUP-01..05, 08)
- [x] `/tickets` list, new, thread (FR-SUP-21)

### Round 6: instructor studio
- [x] `/studio` overview and insights (FR-INS-17)
- [x] `/studio/courses` list; editor with details, drag-and-drop curriculum, lesson editor (mock video upload progress), pricing, media and SEO, preview as learner, submit for review, status (FR-INS-04..06, 09..11)
- [x] Quiz builder with CSV import; assignment builder (FR-INS-08)
- [x] `/studio/sessions` create, registrations, attendance, recording (FR-INS-12)
- [x] `/studio/doubts` inbox with filters and SLA (FR-INS-13)
- [x] `/studio/grading` queue, rubric grading, gradebook with export (FR-INS-14; FR-ASM-05, 08)
- [x] `/studio/announcements` (FR-INS-15)
- [x] `/studio/mentoring` availability and bookings (FR-INS-16)

### Round 7: admin back office
- [x] `/admin` dashboard (FR-ADM-01)
- [x] Users: list, 360 view, enrol, extend, revoke, block, roles, CSV import and export (FR-ADM-02..04, 06)
- [x] Courses: approval queue, pricing, access validity; bundles editor; categories and stages (FR-ADM-07..09; FR-BUN-01)
- [x] Sessions and mentors (FR-ADM-10)
- [x] Site content: home sections, banners, pages, FAQs, help articles, menus, SEO, testimonials (FR-ADM-11; FR-REV-06)
- [x] Resource library management; certificate template and criteria (FR-ADM-12, 13)
- [x] Orders (resend invoice, offline payment, reconcile), refunds queue, coupons, membership plans and subscribers (FR-ADM-14..17; FR-PAY-12)
- [x] Support tickets and doubt monitor (FR-ADM-21, 22)
- [x] Notification templates and delivery log (FR-ADM-24; FR-NOT-04, 08)
- [x] Reports with date filters and CSV export: sales, GST, learners, courses, live, support (FR-RPT-01..06, 12)
- [x] Leads; roles and custom permissions; settings (branding, tax, integrations, maintenance); audit log (FR-ROLE-02; FR-ADM-20, 27..29)

### Round 8: polish and QA
- [ ] Remove every placeholder; empty, loading and error states everywhere
- [ ] Accessibility pass (keyboard, screen reader labels, contrast) and 360px layout pass on every page
- [ ] Browser journeys for UJ-01 to UJ-07 added to `e2e/smoke.mjs`
- [ ] Founder walkthrough and feedback list

## Running and checking

```bash
npm install          # once
npm run dev          # http://localhost:3000
npm run check        # lint + typecheck + unit tests + build (what CI runs)
npm run e2e          # browser smoke test; needs the dev server running and Chrome installed
```

`npm run e2e` uses `puppeteer-core` with your installed Chrome (set `CHROME_PATH` if it is not at the macOS default). Screenshots from a failing run go to `test-results/`.
