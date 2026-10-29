# 20 · Reports and analytics

**Phase:** post-launch. P1 reports in month 2; P2 reports (funnels, cohorts, scheduled emails) in month 4–6.
**Goal:** the numbers founders need to run the business and track the BRD's success metrics: sales, GST, learners, courses, live sessions, support, memberships, funnels and retention, all filterable by date and exportable.
**BRD:** FR-RPT-01 to -06, -12 (P1); FR-RPT-07 to -11, -13 (P2); §4 KPIs O-1 to O-9

## Scope

| In | Deferred |
|---|---|
| Report pages in admin with date range filters and CSV/Excel/PDF export; product analytics events (PostHog) for funnels; nightly summary tables for heavy reports; KPI scorecard; scheduled email reports | A separate data warehouse (revisit beyond ~100k users), real-time dashboards |

## Approach

Two data sources:
1. **The application database** for anything about money, enrolments, progress, sessions and support. Heavy reports read from **summary tables** filled nightly by Celery (and on demand), not from live tables, so they don't slow the app.
2. **Product analytics (PostHog, consent-gated)** for visitor behaviour: page views, traffic source (UTM), funnel steps before signup. Server-side events (signup, purchase) are also sent to PostHog with the user ID, so funnels connect anonymous visits to purchases.

Use a read replica only if report queries start hurting production (unlikely at MVP scale).

## Summary tables (refreshed nightly at 02:00 IST, and per day on demand)

| Table | Grain | Columns |
|---|---|---|
| `daily_sales` | date × product × payment method × state | orders, gross_paise, discount_paise, net_paise, taxable_paise, cgst, sgst, igst, refunds_paise, new_buyer_orders, returning_buyer_orders |
| `daily_learners` | date | signups, verified, onboarded, active_users (any lesson activity), first_purchases |
| `daily_course_stats` | date × course | enrolments, active_learners, lessons_completed, completions, avg_progress |
| `lesson_dropoff` | course × lesson (rebuilt nightly) | started, completed, drop-off % vs previous lesson |
| `daily_support` | date | doubts_created, tickets_created, first_response_p50/p90 (minutes), resolved, sla_breaches, helpful_rate |
| `monthly_memberships` | month × plan | active_start, new, churned, mrr_paise, failed_payments |

Each refresh is idempotent: delete the date's rows and recompute in one transaction.

## Report catalogue

| Report | Phase | Source | Key filters | BRD |
|---|---|---|---|---|
| Sales: revenue by period, product, type, coupon, payment method, state; new vs returning | P1 | `daily_sales` | date, product type, coupon | FR-RPT-01 |
| GST: taxable value, CGST/SGST/IGST by month and state, credit notes | P1 | `invoices`, `credit_notes` (direct, exact) | month | FR-RPT-02 |
| Learners: signups, activations, DAU/MAU, onboarding answer distribution (stage, discipline, institution) | P1 | `daily_learners`, `scholar_profiles` | date | FR-RPT-03 |
| Courses: enrolments, completion rate, average progress, lesson drop-off, quiz performance, ratings | P1 | `daily_course_stats`, `lesson_dropoff`, `quiz_attempts` | course, date | FR-RPT-04 |
| Live sessions: registrations vs attendance, feedback, no-shows | P1 | `session_registrations`, `session_feedback` | date, type | FR-RPT-05 |
| Support: volume, response and resolution times, SLA compliance, satisfaction | P1 | `daily_support` | date, channel | FR-RPT-06 |
| Memberships: MRR, new, churned, renewal rate, plan mix, failed payments | P2 | `monthly_memberships` | month, plan | FR-RPT-07 |
| Funnel: visitor → signup → first purchase → repeat purchase, by UTM source | P2 | PostHog | date, source | FR-RPT-08 |
| Cohort retention: by signup month, % active / purchasing in later months | P2 | app DB (monthly query) | signup month | FR-RPT-09 |
| Instructor and mentor performance | P2 | revenue entries (module 22), ratings, completion | instructor | FR-RPT-10 |
| Institution reports | P2 | module 23 | institution | FR-RPT-11 |

**KPI scorecard** (admin dashboard top): paying learners (O-1), MRR (O-2), completion rate (O-3), average rating / NPS (O-4), renewal rate (O-5), first response time (O-6), institutional contracts (O-7), live attendance rate (O-9). Each tile shows current value, target and trend. LTV:CAC (O-8) needs marketing spend entered monthly in admin (`marketing_spend` table: month, channel, amount).

## Backend steps

1. Summary table migrations and refresh tasks (one function per table, parameterised by date). A `backfill-reports --from --to` CLI.
2. Report endpoints under `/api/admin/reports/{name}` returning `{columns, rows, totals}` with consistent filters (`from`, `to`, plus report-specific). Permission `report.view`; GST and sales also require `order.view`.
3. Exports: `?format=csv|xlsx|pdf`. CSV streamed; XLSX via `openpyxl`; PDF via WeasyPrint with a simple table template. Large exports run as a Celery task and email a time-limited link.
4. PostHog: server-side `capture` for `signed_up`, `onboarded`, `order_paid`, `course_completed`, `subscribed` with `distinct_id = user_id`; the web app calls `posthog.identify(user_id)` after login (only with analytics consent). Pull funnel numbers via the PostHog API, or embed PostHog insights for admins.
5. Scheduled reports (FR-RPT-13): `report_subscriptions` (user, report, filters, frequency weekly/monthly); beat task renders and emails PDFs.
6. Indexes for report queries on base tables (`orders(paid_at)`, `enrolments(created_at)`, `lesson_progress(completed_at)`).

## Frontend steps

1. **`/admin/reports`:** list of reports grouped by area.
2. **Report page template:** date range picker with presets (last 7/30 days, this month, last month, FY to date), filter bar, summary tiles, one chart (line for trends, bar for comparisons), data table with sorting, export menu (CSV / Excel / PDF), "Email me this weekly" toggle.
3. **Lesson drop-off view:** horizontal bars per lesson showing where learners stop, for course improvement.
4. **KPI scorecard** on the admin dashboard with targets editable in settings.
5. Charts follow the shared design tokens; all numbers in Indian formatting (₹1,23,456).

## Tests

- Summary refresh for a day equals a direct calculation from base tables (property test over generated data).
- Refresh is idempotent (run twice, same rows).
- GST report totals equal the sum of invoices minus credit notes for the month, to the paisa.
- Filters and date boundaries respect IST day boundaries (an order at 23:30 IST belongs to that IST date).
- Exports produce identical numbers in CSV, XLSX and PDF.
- Report endpoints return 403 without `report.view`.

## Done when
- [ ] Finance can produce the monthly GST summary and sales report in under a minute
- [ ] Founders see the KPI scorecard against BRD targets
- [ ] Course owners can see lesson drop-off and fix weak lessons
- [ ] (P2) Funnel by traffic source and cohort retention are available
