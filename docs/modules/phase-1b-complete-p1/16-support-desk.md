# 16 · Support desk: doubts, tickets and help centre

**Phase:** post-launch (P1 deferred). Target: month 2. Until then, doubts and support run on WhatsApp and email.
**Goal:** learners ask course doubts from inside lessons and get answers from instructors or TAs within an SLA; non-academic issues go to a ticket system; a searchable help centre answers common questions.
**BRD:** FR-SUP-01 to -05, -08 (doubts); FR-SUP-06, -07 (P2); FR-SUP-20 to -22 (help centre, tickets, WhatsApp/email link); FR-INS-13; FR-ADM-21, -22; FR-RPT-06; BR-08; O-6 (first response < 24–48 h)

## Scope

| In | Deferred |
|---|---|
| Doubts from lesson/course/general page with attachments; routing to course staff (round-robin); statuses; SLA timers with escalation; answer rating; doubt quota per plan; instructor/TA doubt inbox; tickets with categories, priority, internal notes, canned replies; inbound email to tickets; help centre articles with search; support reports | Public course Q&A (P2, FR-SUP-06), video answers (P2), live chat (P2), AI chatbot (P3, module 25), WhatsApp inbound to tickets (with module 18), AI doubt triage (module 25) |

## Data model

| Table | Key columns | Notes |
|---|---|---|
| `doubts` | `id`, `doubt_no`, `user_id`, `course_id` (nullable for general), `lesson_id`, `category` (`concept`, `tool_software`, `assignment`, `other`), `title`, `body` (markdown), `status` (`open` / `in_progress` / `answered` / `resolved` / `reopened` / `closed`), `assignee_id`, `sla_due_at`, `first_response_at`, `resolved_at`, `rating` (`helpful` / `not_helpful`), `escalated_at`, `is_out_of_scope` | |
| `doubt_messages` | `id`, `doubt_id`, `author_id`, `body`, `is_internal_note`, `created_at` | thread |
| `doubt_attachments` | `message_id`, `file_id` | images, PDF, Word, Excel, SPSS output (module 05 upload + scan) |
| `course_staff` | `course_id`, `user_id`, `role` (`instructor` / `ta`), `accepts_doubts`, `last_assigned_at` | round-robin source |
| `support_tickets` | `id`, `ticket_no`, `user_id` (nullable for email-only), `email`, `subject`, `category` (`payment`, `access`, `technical`, `certificate`, `account`, `other`), `priority` (`low` / `normal` / `high` / `urgent`), `status` (`new` / `open` / `waiting_on_customer` / `resolved` / `closed`), `assignee_id`, `channel` (`web` / `email`), `sla_due_at`, `first_response_at`, `resolved_at`, `related_order_id`, `csat` (1–5) | |
| `ticket_messages` | `id`, `ticket_id`, `author_id` (null for customer email), `from_email`, `body`, `is_internal_note`, `email_message_id`, `created_at` | |
| `canned_replies` | `id`, `title`, `body`, `scope` (`ticket` / `doubt` / `both`) | variables: `{{first_name}}`, `{{order_no}}` |
| `help_categories`, `help_articles` | `slug`, `title`, `body` (markdown), `category_id`, `status`, `search_vector`, `helpful_yes`, `helpful_no` | FR-SUP-20 |

Plan settings (`membership_plans` or a default config): `doubt_sla_hours` (48 standard, 24 premium), `out_of_scope_doubts_per_month`.

## Rules

- **Routing (FR-SUP-02):** course doubts go to the `course_staff` member with `accepts_doubts` and the oldest `last_assigned_at` (round-robin). General doubts go to a configurable default queue.
- **SLA (FR-SUP-04):** `sla_due_at = created_at + plan SLA hours`, counted in calendar hours at MVP (business hours later). Pauses don't apply to doubts. Tickets: urgent 4 h, high 12 h, normal 24 h, low 48 h for first response.
- **Escalation:** beat task every 15 min: doubts/tickets past `sla_due_at` with no first response → `escalated_at`, notify admins, show red in dashboards.
- **Scope (BR-08):** staff can mark a doubt out-of-scope with a canned suggestion to book mentoring (module 17). Out-of-scope doubts count against the monthly quota.
- **Quota (FR-SUP-08):** in-scope course doubts unlimited; general/out-of-scope doubts limited per plan per calendar month.
- **Auto-close:** answered doubts with no learner reply for 7 days → `resolved`; resolved for 14 days → `closed`.

## API (main endpoints)

| Method & path | Auth | Purpose |
|---|---|---|
| `POST /api/doubts` | enrolled (course) / user (general) | create; checks quota |
| `GET /api/me/doubts`, `GET /api/doubts/{no}` | owner / assigned staff | thread |
| `POST /api/doubts/{no}/messages` | owner / staff | reply (staff can add `is_internal_note`) |
| `POST /api/doubts/{no}/rate`, `/resolve`, `/reopen` | owner | |
| `GET /api/staff/doubts` | course staff / `support.manage` | inbox: filters course, status, SLA due, assignee (FR-INS-13) |
| `POST /api/staff/doubts/{no}/assign`, `/out-of-scope` | staff | reassign (FR-ADM-22) |
| `POST /api/tickets`, `GET /api/me/tickets`, `POST /api/tickets/{no}/messages` | user | |
| `GET /api/admin/tickets`, `PATCH /api/admin/tickets/{no}` | `support.manage` | queue, assign, priority, status |
| `GET /api/help/articles?q=`, `GET /api/help/articles/{slug}`, `POST .../feedback` | public | |
| CRUD `/api/admin/help/*`, `/api/admin/canned-replies` | `content.manage` / `support.manage` | |
| `POST /api/webhooks/inbound-email` | signed | SES inbound → ticket |

## Backend steps

1. Migrations; new permissions `support.manage`, `content.manage`, and `doubt.answer` (auto-granted via `course_staff`).
2. Doubt service: create (quota, routing, SLA, notify assignee by email), reply (first staff reply sets `first_response_at` and status `answered`; learner reply sets `reopened` if answered), rate, resolve.
3. Ticket service mirrors doubts with priority SLAs.
4. **Inbound email (FR-SUP-22):** SES receiving rule for `support@<domain>` → S3 + SNS → `POST /api/webhooks/inbound-email`. Parse with Python `email`; match an existing ticket by `[#T-1234]` in the subject or `In-Reply-To`; otherwise create a ticket (link to user by email). Strip quoted replies. Outbound ticket emails put `[#T-1234]` in the subject and `Reply-To: support@`.
5. Beat tasks: SLA escalation (15 min), auto-close (daily).
6. Help centre search: Postgres FTS like module 04. Ticket form suggests articles as the learner types the subject (deflection).
7. Notifications (module 10 templates): `doubt.answered`, `doubt.assigned`, `ticket.created`, `ticket.reply`, `sla.escalated`.
8. Reports (module 20): volume, first-response time p50/p90, resolution time, SLA compliance %, helpful rate (FR-RPT-06).

## Frontend steps

1. **Player:** "Ask a doubt" tab under each lesson: form with title, details, attachments; list of the learner's doubts for this lesson.
2. **`/doubts`:** learner's doubts with status pills and SLA expectation ("Expected reply by Tue 4 pm").
3. **Doubt thread page:** messages, attachments, rate (helpful / not), resolve, reopen.
4. **`/help`:** search box, categories, articles, "Was this helpful?", and "Contact support" → ticket form with article suggestions; `/tickets` list and thread.
5. **Staff doubt inbox** (`/teach/doubts` and `/admin/doubts`): list sorted by SLA due with colour (green / amber / red), filters, thread view with canned replies, internal notes, assign, out-of-scope action.
6. **Admin tickets:** queue, assignment, priority, linked order and user 360 panel (from module 11), canned replies, macros to set status.
7. **Admin help editor** (markdown with preview).

## Tests

- Round-robin assigns in order and skips staff with `accepts_doubts = false`.
- SLA due computed per plan; escalation fires once.
- Quota blocks the N+1th out-of-scope doubt in a month and resets next month.
- Learner can't read another learner's doubt; TA can only read doubts for assigned courses.
- Inbound email threads onto an existing ticket via subject tag and via `In-Reply-To`; quoted text stripped.
- Auto-close transitions on schedule.

## Done when
- [ ] A learner asks a doubt from a lesson, the TA is notified, answers within the inbox, and the learner rates it
- [ ] An overdue doubt escalates to admin
- [ ] An email to support@ creates a ticket, and a staff reply threads back to the learner's inbox
- [ ] Help centre search returns relevant articles; support report shows first-response times
