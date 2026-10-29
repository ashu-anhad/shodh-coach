# 22 · Instructor marketplace and payouts

**Phase:** P2. Target: month 5–7, once external instructors are ready to join.
**Goal:** external instructors apply, sign the agreement, build courses in a self-service studio, see their analytics and earnings, and get paid monthly with revenue share and TDS handled correctly.
**BRD:** FR-INS-01, -02, -03, -07 (auto captions), -17, -18, -19; FR-WEB-15; FR-ADM-18; FR-AUTH-09 (2FA for instructors, with module 27); BR-07; LEG-04, LEG-06; ETH-03; UJ-07

## Scope

| In | Deferred |
|---|---|
| Instructor application and approval, digital agreement acceptance, payout details (PAN, bank, GSTIN), instructor studio at `/teach` (reusing module 05 builder with own-course permissions), instructor dashboard and course analytics, revenue ledger per sale/refund, revenue share rules, monthly statements, 30-day hold, TDS deduction, payout batches via bank transfer file or RazorpayX, public instructor pages, public review replies, auto captions via Mux | Multi-currency payouts, instructor-run coupons beyond admin approval, co-instructor splits beyond a fixed percentage |

## Data model

| Table | Key columns | Notes |
|---|---|---|
| `instructor_applications` | `id`, `user_id`, `qualifications`, `expertise`, `sample_video_url`, `proposed_course`, `status` (`submitted` / `under_review` / `approved` / `rejected`), `reviewed_by`, `notes` | FR-INS-01 |
| `agreements` | `id`, `type` (`instructor`), `version`, `body_markdown`, `effective_from` | |
| `agreement_acceptances` | `user_id`, `agreement_id`, `accepted_at`, `ip`, `user_agent`, `signature_name` | FR-INS-02, ETH-03 code of conduct included |
| `payout_profiles` | `user_id` (PK), `legal_name`, `pan` (encrypted), `bank_account_no` (encrypted), `ifsc`, `account_holder`, `gstin` (nullable), `is_gst_registered`, `verified_at`, `verified_by` | encrypt at application level (Fernet key in Secrets Manager); show only last 4 digits |
| `revenue_share_rules` | `id`, `course_id` (nullable = instructor default), `instructor_id`, `channel` (`instructor_referred` / `platform_marketed` / `membership` / `institution`), `share_bp`, `effective_from` | BR-07: e.g. 7000 for instructor-referred, 5000 for platform-marketed |
| `revenue_entries` | `id`, `instructor_id`, `source_type` (`order_item` / `refund` / `membership_pool` / `mentoring` / `work_review` / `adjustment`), `source_id`, `course_id`, `gross_paise`, `gst_paise`, `gateway_fee_paise`, `net_paise`, `share_bp`, `instructor_amount_paise` (negative for refunds), `available_on` (= sale date + 30 days), `statement_id`, `created_at` | append-only ledger |
| `payout_statements` | `id`, `instructor_id`, `period` (month), `opening_balance`, `earnings`, `refund_reversals`, `adjustments`, `tds_paise`, `gst_on_payout_paise` (if instructor GST-registered), `payable_paise`, `status` (`draft` / `approved` / `paid` / `failed`), `paid_at`, `utr`, `pdf_s3_key` | FR-INS-18 |
| `payout_batches` | `id`, `period`, `statement_ids`, `method` (`bank_file` / `razorpayx`), `status`, `file_s3_key`, `created_by` | FR-ADM-18 |

## Revenue rules (BR-07, percentages pending Q-10)

- **Net revenue** per order item = amount paid − GST − allocated gateway fee (from Razorpay payment `fee` and `tax` fields, allocated by line amount) − refunds.
- **Channel** decided by attribution: an order using the instructor's own referral link or coupon within the cookie window → `instructor_referred`; otherwise `platform_marketed`.
- **Bundles:** net revenue split across courses in proportion to their list prices, then each course's share applies.
- **Memberships:** a monthly pool = membership net revenue × pool %; split among instructors by minutes watched by members in their courses that month.
- **Refunds** create negative entries; a refund after payout is recovered from the next statement.
- **Hold:** entries become available 30 days after the sale (covers the refund window).
- **TDS (LEG-04):** deduct at the applicable rate under the relevant section (for example professional or technical fees) once thresholds are crossed; rate and section must be confirmed with the CA and stored in settings, not hard-coded. Issue TDS certificates per quarter from the accounting system.
- **GST on payouts:** if the instructor is GST-registered, they invoice the platform with GST; statements show it separately.

## API (main endpoints)

| Area | Endpoints |
|---|---|
| Public | `GET /api/instructors/{slug}` (profile, courses, ratings); `POST /api/instructor-applications` (FR-WEB-15) |
| Instructor | `GET/PUT /api/teach/payout-profile`; `POST /api/teach/agreements/{id}/accept`; `GET /api/teach/dashboard`; `GET /api/teach/courses/{id}/analytics`; `GET /api/teach/earnings?from&to`; `GET /api/teach/statements`, `/statements/{id}/pdf`; `POST /api/teach/reviews/{id}/reply` (FR-INS-19) |
| Admin | applications review; revenue rules CRUD; `POST /api/admin/payouts/statements/generate?period=`; approve statements; create batch → bank file download or RazorpayX payouts; mark paid with UTR; adjustments with reason |

## Backend steps

1. Migrations; application-level encryption helper for PAN and bank account; permissions `instructor.manage`, `payout.manage`.
2. Application workflow: submit → admin review → approve grants the `instructor` role and sends the agreement link. Instructors can't publish until the current agreement is accepted and the payout profile exists (FR-INS-02/03).
3. Instructor studio: module 05 already supports `course.manage_own`; add guards so instructors only see their courses, analytics and learners' names (not emails) unless the course needs it.
4. **Ledger writer:** a hook in module 07 fulfilment (and module 14 refunds, module 17 mentoring) writes `revenue_entries` inside the same transaction. A daily task fetches gateway fees for captured payments and fills `gateway_fee_paise` before entries become available.
5. Membership pool task monthly on the 1st.
6. **Statements:** monthly task on the 5th builds draft statements from available, unassigned entries; computes TDS per settings; renders PDF; admin reviews and approves.
7. **Payouts:** generate a bank bulk-transfer CSV in your bank's format, or use RazorpayX Payouts API (contacts + fund accounts + payouts) with payout webhooks updating status. Mark statements paid with UTR; email instructors.
8. **Analytics** (FR-INS-17): enrolments, revenue, ratings, completion rate, lesson drop-off (module 20 summary tables), quiz performance, live attendance, scoped to the instructor's courses.
9. **Auto captions** (FR-INS-07): request Mux auto-generated captions on upload (language English) and let instructors edit the text track (download VTT, edit, re-upload as a text track).

## Frontend steps

1. **"Teach with us" page** and application form.
2. **Onboarding checklist** in `/teach`: agreement → payout details → first course draft → submit for review.
3. **Instructor dashboard:** tiles (this month's earnings, enrolments, rating, completion), revenue chart, top courses, recent reviews with reply.
4. **Course analytics page:** funnel (views → enrolments → completions), lesson drop-off bars, quiz difficulty table, live attendance.
5. **Earnings:** ledger table with filters (sale, refund, membership pool), "available on" dates, statements list with PDF.
6. **Payout details form** with masked display and verification status.
7. **Admin:** applications queue, revenue rules editor (with effective dates), statements review table, batch creation and bank file download, mark paid.
8. **Public instructor page:** bio, credentials, courses, ratings.

## Tests

- Revenue entry amounts for single course, bundle split, coupon-discounted order, refund reversal and refund after payout recovery.
- Channel attribution (referral within window vs outside).
- Membership pool split by watch minutes sums exactly to the pool.
- Hold: entries unavailable before 30 days.
- TDS applied per configured rate and threshold.
- Statement generation is idempotent per period; entries never land in two statements.
- PAN/bank encrypted at rest; API returns masked values only; instructors can't see each other's data.

## Done when
- [ ] An external instructor applies, is approved, accepts the agreement, adds payout details, publishes an approved course
- [ ] Sales and refunds produce correct ledger entries; a monthly statement with TDS is generated, approved and paid
- [ ] Instructors see their own analytics and earnings, and nothing else
