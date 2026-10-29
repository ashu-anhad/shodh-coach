# 17 · Mentoring and work review

**Phase:** post-launch. Mentoring is P1 deferred (target month 2–3); work review is P2 (target month 4–5).
**Goal:** learners book paid or credit-based one-on-one sessions with mentors who manage their own availability, and submit documents for rubric-based expert feedback, never rewriting (ETH-04).
**BRD:** FR-SUP-12 to -17 (P1), -18, -19 (P2); FR-SUP-09 to -11 (work review, P2); FR-INS-16; FR-REV-04 (mentor ratings, P2); ETH-02, ETH-03, ETH-04; BR-03 (24 h cancellation); UJ-05

## Scope

| In | Deferred |
|---|---|
| Mentor profiles, weekly availability with blocked dates, buffer and daily cap, slot booking (30/60 min), payment or credits, agenda and attachments, meeting link, reminders, reschedule/cancel rules, session notes and action items, mentor ratings, credit packs, mentorship packages; work review requests, reviewer assignment, rubric feedback with annotated file, turnaround SLA | Two-way calendar sync (P2 stretch: Google Calendar free/busy read first), dedicated long-term mentor assignment (P2), video calls embedded in the platform |

## Data model

| Table | Key columns | Notes |
|---|---|---|
| `mentor_profiles` | `user_id` (PK), `headline`, `bio`, `expertise` (text[]), `methods` (text[]), `tools` (text[]), `languages` (text[]), `price_30_paise`, `price_60_paise`, `accepts_credits`, `timezone`, `buffer_min` (default 15), `max_sessions_per_day`, `min_notice_hours` (default 12), `booking_window_days` (default 30), `meeting_url_default` (personal Zoom/Meet), `is_active`, `rating_avg`, `rating_count` | FR-SUP-12 |
| `mentor_availability_rules` | `id`, `mentor_id`, `weekday` (0–6), `start_time`, `end_time` (in mentor timezone) | weekly recurring |
| `mentor_blocked_dates` | `mentor_id`, `date`, `reason` | |
| `mentoring_bookings` | `id`, `booking_no`, `mentor_id`, `learner_id`, `starts_at`, `duration_min`, `status` (`held` / `confirmed` / `completed` / `cancelled_by_learner` / `cancelled_by_mentor` / `no_show`), `hold_expires_at`, `payment_type` (`order` / `credit` / `package`), `order_item_id`, `credit_txn_id`, `agenda`, `meeting_url`, `integrity_accepted_at`, `rescheduled_from_id`, `cancel_reason` | exclusion constraint on (`mentor_id`, `tstzrange(starts_at, starts_at + duration + buffer)`) for active statuses: double-booking impossible at DB level |
| `booking_attachments` | `booking_id`, `file_id` | |
| `session_notes` | `booking_id` (PK), `summary`, `action_items` (jsonb list), `resources` (jsonb), `shared_at` | FR-SUP-17 |
| `mentor_ratings` | `booking_id` (PK), `rating` 1–5, `comment` | |
| `credit_accounts`, `credit_transactions` | `user_id`, `credit_type` (`mentoring_30`, `mentoring_60`, `work_review`), `amount` (+/-), `source` (`bundle`, `membership`, `pack`, `refund`, `admin`), `ref_id`, `expires_at` | credits granted by bundles (FR-BUN-01), memberships (module 15) and credit-pack products |
| `work_review_requests` | `id`, `request_no`, `learner_id`, `type` (`questionnaire`, `synopsis_draft`, `literature_matrix`, `analysis_output`, `paper_draft`, `other`), `file_id`, `context` (what feedback they want), `status` (`submitted` / `assigned` / `in_review` / `delivered` / `clarification_needed` / `closed`), `reviewer_id`, `due_at`, `delivered_at`, `credit_txn_id`, `integrity_accepted_at` | |
| `review_rubrics` | `id`, `type`, `criteria` (jsonb: name, description, scale) | per document type |
| `review_feedback` | `request_id`, `rubric_scores` (jsonb), `summary`, `annotated_file_id`, `delivered_by` | comments only (ETH-04) |

## Slot generation

`available_slots(mentor, date_range, duration)`:
1. Expand weekly rules into concrete intervals in the mentor's timezone for each date in range (within `booking_window_days`, after `now + min_notice_hours`).
2. Remove blocked dates, existing active bookings (+ buffer on both sides), and days already at `max_sessions_per_day`.
3. Split into slots on 30-minute boundaries of length `duration`.
4. Return in UTC; the UI shows them in the learner's timezone.

## Booking flow

1. Learner picks a slot → `POST /api/mentoring/bookings` creates a `held` booking (`hold_expires_at = now + 10 min`). The exclusion constraint prevents two holds on the same slot.
2. Learner accepts the academic integrity notice (ETH-02) and adds agenda and attachments.
3. Pay: credit → debit the credit and confirm immediately; otherwise a module 07 order with product type `mentoring_session` → confirm in the fulfilment transaction.
4. Expired holds are released by a beat task every minute.
5. Confirmation: meeting URL (mentor's default, or Zoom API meeting when module 09's Zoom automation exists), ICS for both, reminders 24 h and 1 h (module 10/18).

**Cancel/reschedule (FR-SUP-16):** learner can cancel or reschedule free until 24 h before (configurable); after that, cancel is allowed but non-refundable (credit not returned). Mentor cancellations always refund or return credit and notify the learner. Reschedule = cancel + new booking linked by `rescheduled_from_id`, no new payment.

## Work review flow

1. Learner submits a document (type, file, what feedback they want) and accepts the integrity notice. Uses a `work_review` credit or a paid order.
2. Admin assigns a reviewer (or auto-assign by type expertise); `due_at` = turnaround per type (e.g. 5 working days) shown before submission (FR-SUP-11).
3. Reviewer downloads, scores the rubric, writes a summary and uploads an annotated file (comments only). A checklist reminds reviewers of ETH-04; admins spot-check a sample.
4. Delivered → learner notified; one clarification round allowed (`clarification_needed` → reviewer answers) then closed.

## API (main endpoints)

| Method & path | Purpose |
|---|---|
| `GET /api/mentors`, `GET /api/mentors/{id}` | directory with filters (expertise, tool, language, price) |
| `GET /api/mentors/{id}/slots?from=&to=&duration=` | available slots |
| `POST /api/mentoring/bookings`, `POST .../{no}/confirm`, `.../cancel`, `.../reschedule` | booking lifecycle |
| `GET /api/me/mentoring` | learner's bookings, notes |
| `POST /api/mentoring/bookings/{no}/rating` | after completion |
| `GET/PUT /api/mentor/availability`, `/blocked-dates`, `/profile` | mentor self-service (FR-SUP-13, FR-INS-16) |
| `GET /api/mentor/bookings`, `PUT .../{no}/notes`, `POST .../{no}/complete`, `.../no-show` | |
| `GET /api/me/credits` | credit balances and expiry |
| `POST /api/work-reviews`, `GET /api/me/work-reviews`, `GET /api/work-reviews/{no}` | learner |
| `GET /api/reviewer/queue`, `POST /api/reviewer/work-reviews/{no}/feedback` | reviewer |
| admin: mentors CRUD, bookings list, work review assignment, rubrics, credit adjustments | `mentoring.manage` |

## Backend steps

1. Migrations including the `btree_gist` extension and the exclusion constraint on bookings.
2. Slot generator as a pure function with timezone-heavy unit tests (IST and a non-IST mentor, DST zone for completeness).
3. Credit ledger service (grant, debit with `SELECT ... FOR UPDATE` on the account, expire via beat task). Hook bundle and membership fulfilment to grant credits.
4. Booking service and hold expiry task; fulfilment integration with module 07 (`mentoring_session` and `credit_pack` product types; price from mentor profile).
5. Status task: confirmed bookings past end → `completed` unless marked no-show; prompt mentor for notes; prompt learner for rating (FR-REV-04).
6. Refund integration (module 14): mentoring eligibility uses `mentoring_notice_hours`.
7. Work review service, rubric seeding, reviewer assignment, due-date tracking, overdue alerts (beat).
8. Payouts: completed bookings and delivered reviews create revenue entries for module 22.

## Frontend steps

1. **`/mentors`:** directory cards (photo, headline, expertise chips, rating, price from), filters.
2. **Mentor profile page:** bio, expertise, reviews, a week-view slot picker in the learner's timezone, duration toggle.
3. **Booking flow:** slot → agenda + attachments + integrity checkbox → pay (credits shown first if available) → confirmation with Add to calendar.
4. **`/mentoring`:** upcoming and past sessions, join button (active 10 min before), reschedule/cancel with the policy shown, notes and action items after the session, rating prompt.
5. **Mentor workspace** (`/teach/mentoring`): availability editor (weekly grid + blocked dates + buffer/cap settings), upcoming bookings with agendas and attachments, notes editor with action items.
6. **Work review:** submit page with type picker, turnaround and integrity notice; status tracker; feedback view with rubric scores, summary and annotated file download.
7. **Reviewer queue** with due dates, rubric form, annotated upload, ETH-04 checklist.
8. **Admin:** mentor management, bookings overview, review assignment board, credit adjustments with reason.

## Tests

- Slot generation respects rules, blocked dates, buffer, notice, daily cap and timezones.
- Two concurrent holds for one slot → one succeeds (exclusion constraint).
- Expired holds release; confirming an expired hold fails cleanly.
- Credit debit is atomic and can't go negative; mentor cancellation returns the credit.
- Learner cancel inside 24 h is non-refundable; outside is refundable.
- Learner can't see another learner's booking, notes or review files.
- Work review due date and overdue alert; one clarification round enforced.

## Done when
- [ ] A mentor sets availability; a learner books with a credit and another pays via checkout; both get calendar invites and reminders; the mentor shares notes; the learner rates the session
- [ ] Double-booking is impossible even under concurrent requests
- [ ] A learner submits a synopsis draft and receives rubric feedback with an annotated file within the turnaround
