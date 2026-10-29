# 11 · Admin back office

**Day:** 10, with course, bundle and session editors already built in modules 05 and 09
**Goal:** the screens founders and support staff need to run the business day to day: dashboard, users, enrolments, orders, coupons, leads, settings and audit log, with CSV exports.
**BRD:** FR-ADM-01 to -04, -06 (export), -07, -09, -10, -11 (partial), -14, -16, -20, -27 (partial), -29; FR-PAY-12; FR-RPT-01, -03, -12 (CSV); SEC-12

## Scope

| In | Deferred |
|---|---|
| Dashboard KPIs, user search and 360 view, role assignment, block/unblock, manual enrol/unenrol/extend, offline payment recording, order list and detail with invoice resend, coupon management, leads list, testimonials, business and tax settings, audit log viewer, CSV exports | Refund queue in the app (use the Razorpay dashboard and record the outcome by revoking access manually), membership plans, ticket system, doubt monitoring, impersonation (P2), feature flags (P2), custom role editor (P2), full CMS for home sections (edit featured flags only), scheduled reports (P2) |

## Pages and permissions

| Route | Permission | Contents |
|---|---|---|
| `/admin` | any `admin.*` or staff role | dashboard |
| `/admin/users` | `user.view` | search by name, email or mobile; filters by role, status, joined date |
| `/admin/users/:id` | `user.view` (actions need `user.manage` / `enrolment.manage`) | 360 view |
| `/admin/courses`, `/admin/bundles` | `course.manage` / `bundle.manage` | module 05 editors |
| `/admin/sessions` | `session.manage` | module 09 editor |
| `/admin/orders` | `order.view` | list with filters: status, date range, provider, coupon, search by order no or email |
| `/admin/orders/:orderNo` | `order.view` (actions need `order.manage`) | detail |
| `/admin/coupons` | `coupon.manage` | list, create, edit, deactivate, usage |
| `/admin/leads` | `lead.view` | list by type, date; CSV |
| `/admin/testimonials` | `course.manage` | CRUD with consent date required |
| `/admin/stages` | `course.manage` | roadmap stages (module 03) |
| `/admin/settings` | `settings.manage` | business, tax and invoice settings; support and grievance contacts |
| `/admin/audit-log` | `audit.view` | filter by actor, action, entity, date |
| `/admin/account-requests` | `user.manage` | data export and deletion requests (module 02) |

## API (all under `/api/admin`, each guarded by the permission above)

| Method & path | Purpose |
|---|---|
| `GET /dashboard?range=7d|30d|mtd` | revenue (paid orders total, incl. and excl. GST), orders count, new signups, active learners (activity in range), top courses by revenue, upcoming sessions, pending account requests |
| `GET /users`, `GET /users/{id}` | user detail: profile, roles, enrolments with source and expiry, orders, certificates, sessions registered, recent notification logs, recent audit entries |
| `POST /users/{id}/roles` / `DELETE /users/{id}/roles/{code}` | grant / remove role (`role.manage`) |
| `POST /users/{id}/block` / `/unblock` | block destroys all sessions |
| `POST /users/{id}/enrolments` | `{course_id or bundle_id, access_days?, reason}` → `enrolment.grant(source="admin")` + email |
| `PATCH /enrolments/{id}` | `{expires_at, reason}` (extend) |
| `DELETE /enrolments/{id}/grants/{grant_id}` | `{reason}` revoke |
| `POST /users/{id}/resend-verification`, `POST /users/{id}/send-password-reset` | support helpers |
| `POST /orders/offline` | `{user_id, items, amount_paise, reference, paid_on, billing}` → creates a paid order with `provider="offline"`, fulfils, invoices (FR-PAY-12) |
| `GET /orders`, `GET /orders/{order_no}` | payments attempts, webhook events, invoice, coupon |
| `POST /orders/{order_no}/resend-confirmation` | re-send email with invoice |
| `POST /orders/{order_no}/reconcile` | ask the provider now and fulfil if captured |
| `POST /orders/{order_no}/force-fulfil` | `{reason}` (required): fulfil an order whose captured amount doesn't match, after a human check (`order.manage`, audited; see payment-reconciliation runbook) |
| `POST /orders/{order_no}/mark-refunded` | `{amount_paise, provider_refund_id, reason, revoke_access}`: records a refund done in the Razorpay dashboard and revokes grants (interim until in-app refunds) |
| CRUD `/coupons`, `GET /coupons/{id}/redemptions` | |
| `GET /leads`, CRUD `/testimonials`, `GET/PUT /settings` | |
| `GET /audit-logs` | |
| `GET /exports/{entity}.csv?filters` | entities: `users`, `orders`, `order-items`, `enrolments`, `leads`, `registrations`, `gst-summary` |

## Backend steps

1. **Router per area** under `app/modules/admin/`, each endpoint with `require_permission(...)`.
2. **Every mutation writes an audit log** with before/after snapshots (FR-ADM-29, SEC-12). Mutations that need a `reason` reject an empty one.
3. **Dashboard queries:** plain SQL aggregates over `orders`, `users`, `enrolments` and `lesson_progress`, cached 60 s in Redis. Revenue excludes refunded amounts.
4. **Offline order:** reuse the module 07 pricing for line snapshots (with the given total as an override), then the same fulfilment transaction (enrolments, invoice numbering) with `provider="offline"` and a `payments` row holding the reference. Send the confirmation email.
5. **Mark refunded (interim):** set the order to `refunded` or `partially_refunded`, add a `refunds` record (`order_id`, `amount_paise`, `provider_refund_id`, `reason`, `created_by`), and if `revoke_access`, call `enrolment.revoke` for each item (FR-REF-04). Credit notes are generated later when in-app refunds are built. Until then, track them with the CA.
6. **CSV exports:** stream with `StreamingResponse` and the `csv` module. Format dates in IST. Amounts in rupees with 2 decimals. Cap at 100k rows. Audit each export (contains personal data).
7. **GST summary export** (FR-RPT-02 basic): per month and per state: taxable value, CGST, SGST, IGST, invoice count. Built from `invoices`.
8. **Blocking a user:** status `blocked`, destroy sessions, and deny login with "Your account is blocked. Contact support."

## Frontend steps

1. **Admin layout:** side nav filtered by permission (module 01); breadcrumb; global search box (users by email, orders by order no).
2. **Dashboard:** KPI tiles (revenue, orders, signups, active learners) with range switcher; a revenue-by-day line chart; top courses table; upcoming sessions; pending account requests.
3. **Users list and 360 view:** header with name, email, status, roles and actions (Block, Grant role, Enrol, Send reset). Tabs: Enrolments (extend, revoke with reason dialog), Orders, Certificates, Sessions, Emails (notification logs), Activity (audit). Every destructive action has a confirmation dialog that requires a reason.
4. **Orders list and detail:** status pills, filters, CSV export. Detail shows items, totals with GST split, payment attempts with error messages, webhook events timeline, invoice download, and actions (Resend confirmation, Reconcile now, Mark refunded).
5. **Record offline payment:** a form (user picker, products, amount, reference, date, billing) with a summary before confirming.
6. **Coupons:** list with usage counts; editor covering every field from module 07 with inline explanations ("Applies to items already on sale").
7. **Settings:** business details, GSTIN (format validated), state, address, SAC code, invoice prefix, support email, grievance officer name and contact. Show a warning that changes affect new invoices only.
8. **Audit log:** filterable table with an expandable JSON diff of before/after.
9. **Tables** use the shared responsive `Table`, server-side pagination, and URL-synced filters.

## Tests

- Every admin endpoint returns 403 for a learner (a parametrised test over the router).
- Mutations without a reason are rejected; audit rows have correct before/after.
- An offline order creates the enrolment and the next invoice number.
- Mark refunded with `revoke_access` removes access unless another grant exists.
- CSV export respects filters, formats amounts and dates, and is audited.
- Blocking destroys sessions and stops login.

## Done when
- [ ] Support can find a learner by email, see everything about them and fix access in under a minute
- [ ] Finance can export orders and the GST summary for a month
- [ ] Every admin change shows up in the audit log
- [ ] An offline bank-transfer sale can be recorded end to end
