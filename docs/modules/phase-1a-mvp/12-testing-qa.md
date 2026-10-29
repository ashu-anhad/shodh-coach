# 12 · Testing and QA

**Week:** 3 (days 11–15). Automated tests are written inside every module from day 1; week 3 is for end-to-end verification, payment testing, security, performance and bug fixing.
**Goal:** confidence that a real learner can sign up, pay, learn and get a certificate without errors, and that money and access can't go wrong.
**BRD:** NFR-01, -02, -05, -09, -10, -13, -14, -17; SEC-01 to -14

## Week 3 plan

| Day | Focus |
|---|---|
| 11–12 | Razorpay integration (module 07). In parallel: write Playwright end-to-end tests for the critical journeys |
| 13 | Payment test matrix on staging (Razorpay test mode). Fix blockers the same day |
| 14 | Security pass, device and browser testing, accessibility checks |
| 15 | Performance test, full regression of the journeys, bug triage, freeze for deployment |

## Test layers

| Layer | Tool | Where | What |
|---|---|---|---|
| Unit | pytest, vitest | CI on every PR | pricing, GST, coupons, access rules, grading, completion rules, formatting |
| Integration | pytest with real Postgres and Redis (CI service containers), Celery eager | CI | services with DB: fulfilment, webhooks, sessions, permissions, invoice numbering |
| API contract | generated client drift check | CI | frontend and backend agree |
| End to end | Playwright | CI against a docker-compose stack (mock payments); manually against staging (Razorpay test) | critical journeys below |
| Exploratory | manual | staging, real phones | everything a script misses |

## Critical journeys (Playwright, must pass before go-live)

1. **Discover and buy (UJ-01):** home → catalogue filter → course page → Add to cart → signup → verify email (read the link from Mailpit) → checkout with a coupon → mock pay success → status page → "My Learning" shows the course → invoice downloads.
2. **Onboarding (UJ-02):** new user → onboarding 4 steps → dashboard shows the next step for the chosen stage.
3. **Learn and certify (UJ-03):** enrolled learner → play video (seek to 95%) → lesson ticks → text lesson complete → pass the quiz → certificate appears → verification page shows valid.
4. **Live session (UJ-04):** guest registers for a webinar → confirmation email with ICS → (with the clock moved) Join button appears inside the reveal window.
5. **Bundle:** buy a bundle → all its courses appear → buying an owned course warns instead of charging.
6. **Admin support:** admin finds a user → manual enrol → learner sees the course → admin revokes → access gone.
7. **Account security:** reset password → old sessions logged out; third login evicts the oldest session.

## Payment test matrix (Razorpay test mode on staging)

Use Razorpay's published test cards and test UPI IDs (from their docs) for success and failure.

| # | Case | Expected |
|---|---|---|
| P1 | Card success | order paid, access granted, invoice and email once |
| P2 | Card failure | order pending with error shown; retry on the same order succeeds |
| P3 | UPI success (test VPA) | as P1 |
| P4 | UPI failure | as P2 |
| P5 | Close checkout without paying | order pending; expires after 30 min; no access |
| P6 | Replay the same webhook from the Razorpay dashboard | no second invoice or enrolment |
| P7 | Webhook endpoint down during payment (stop api container), then up | expiry task or reconciliation fulfils it; learner gets access |
| P8 | Tampered webhook (bad signature, via curl) | 400; nothing changes |
| P9 | 100% coupon | free path; access; no invoice |
| P10 | Coupon limit reached by another user mid-checkout | clear error on order creation |
| P11 | Same-state billing vs other-state billing | CGST+SGST vs IGST on invoice |
| P12 | GSTIN entered | buyer GSTIN on invoice |
| P13 | Two tabs paying the same order | one capture; any extra payment flagged for manual refund |
| P14 | Client success callback forged without payment | no access |

Record each result (pass/fail, screenshot, order no) in `docs/qa/payment-matrix.md`.

## Security checklist (SEC-01 to SEC-14, OWASP Top 10)

- [ ] HTTPS everywhere; HSTS header; HTTP redirects to HTTPS
- [ ] Cookies: `oa_session` is httpOnly + Secure + SameSite=Lax; `oa_csrf` is Secure
- [ ] CSRF enforced on all unsafe methods except signature-verified webhooks
- [ ] Every `/api/admin/*` and `/api/studio/*` route returns 403 for a learner (automated sweep)
- [ ] IDOR: user A can't read user B's orders, invoices, certificates PDFs, quiz attempts or progress (try swapping IDs)
- [ ] Locked lesson content, playback tokens, resource URLs and join links are never exposed without access
- [ ] Rate limits fire on login, signup, forgot-password, leads, verify and coupon quote
- [ ] Password policy and lockout work; errors don't reveal whether an email exists
- [ ] Uploads: content-type and size enforced by the presigned policy; infected test file (EICAR) is blocked
- [ ] Markdown rendering is sanitised (try `<script>` and `javascript:` links in a lesson and an FAQ)
- [ ] Open redirect: `next=https://evil.com` is ignored
- [ ] Secrets: none in the repo (`gitleaks` scan), none in logs (search logs for "password", "secret", "token")
- [ ] Dependency scan: `pip-audit` and `npm audit` with no high/critical issues left
- [ ] Security headers on the web app: `Content-Security-Policy` (allow Mux, Razorpay, GA after consent), `X-Content-Type-Options`, `Referrer-Policy`, `frame-ancestors 'none'`
- [ ] Admin accounts use strong unique passwords. 2FA is P2, so restrict admin use to known people until it exists.

## Device, browser and accessibility

| Check | Target |
|---|---|
| Browsers | latest 2 of Chrome, Edge, Firefox, Safari; Android Chrome; iOS Safari (NFR-13) |
| Devices | a low-end Android phone on 4G, an iPhone, a laptop at 1366px, a large desktop |
| Width | every learner page usable at 360px with no horizontal scroll (FR-MOB-01) |
| Video | playback at 240p/360p on throttled network; resume works; captions show when present (NFR-03) |
| Accessibility | axe has no serious issues on key pages; keyboard-only run through signup, checkout and the player; screen reader (VoiceOver/TalkBack) spot check (NFR-10) |
| Time zones | set the device to another zone; session times display correctly |

## Performance

- **Lighthouse (mobile):** home, catalogue, course page and dashboard reach LCP < 2.5 s and performance ≥ 90 (NFR-01).
- **Load test with k6 on staging** (sized to match production):
  - Scenario: 70% browse catalogue and course API, 20% learner dashboard and progress posts, 10% checkout quotes
  - Ramp to **500 concurrent virtual users** over 5 min and hold 10 min (NFR-04)
  - Pass: p95 API latency < 500 ms (NFR-02), error rate < 0.5%, no DB connection exhaustion
- Spike test: 10× normal arrival on `/api/live/sessions/{slug}/register` for 2 min (NFR-05). Capacity is never exceeded and errors stay below 1%.
- Fix findings with indexes, Redis caching, connection pool sizing and Uvicorn worker count.

## Bug triage

| Severity | Definition | Rule |
|---|---|---|
| S1 | money, access or data wrong; security hole; crash on a critical journey | fix before launch, no exceptions |
| S2 | journey works with a workaround; wrong text on invoices or emails | fix before launch unless signed off |
| S3 | cosmetic, rare edge case | backlog |

Track bugs as GitHub issues labelled `S1`/`S2`/`S3` and with the module number. Each fix gets a regression test where possible.

## Exit criteria for week 3

- [ ] All 7 Playwright journeys pass in CI and manually on staging
- [ ] Payment matrix P1–P14 all pass
- [ ] Security checklist complete, no open S1/S2
- [ ] Load test passes the thresholds
- [ ] CA has reviewed a sample invoice (same-state, other-state, with GSTIN)
- [ ] Legal pages reviewed and final
