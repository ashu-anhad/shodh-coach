# 15 · Memberships and subscriptions

**Phase:** post-launch (P1 deferred). Target: month 2–3, after refunds (module 14).
**Goal:** sell monthly, quarterly and annual membership plans that unlock included courses and benefits, with recurring billing through Razorpay Subscriptions (UPI Autopay, card mandates), renewal reminders, payment-failure retries, grace periods and self-service cancellation.
**BRD:** FR-SUB-01 to -04, -08; FR-SUB-05 (upgrade/downgrade, P2), -06 (trial, P2), -07 (pause, P2); BR-13; UJ-06; FR-WEB-04; FR-ADM-17; FR-RPT-07

## Scope

| In | Deferred |
|---|---|
| Plan management, recurring billing via Razorpay Subscriptions, one-time annual purchase option, membership-based course access, benefits (live sessions included, discount on other purchases), renewal reminders, dunning and grace period, cancel auto-renew, expiry with progress retained, invoices per renewal, pricing page with plans | Upgrade/downgrade with proration (P2), free trial (P2), pause (P2), student verification discount (P2), doubt quota and mentoring credits as benefits (arrive with modules 16 and 17) |

## How it fits the access model

A membership doesn't create enrolments for every course up front. Instead, `access.can_view_lesson` (module 06) gains one rule: **allowed if the user has an active membership whose plan includes the course** (directly, by category, or "all courses"). When a member first opens an included course, create an enrolment with `source = membership` and `expires_at = null` (access is governed by the membership check), so progress, dashboard and certificates work unchanged. When the membership ends, the access rule stops passing; progress stays (FR-SUB-08).

## Data model

| Table | Key columns | Notes |
|---|---|---|
| `membership_plans` | `id`, `code`, `name` (Basic / Pro / Premium), `description`, `features` (jsonb list for pricing page), `billing_period` (`monthly` / `quarterly` / `annual`), `price_paise`, `gst_rate_bp`, `razorpay_plan_id`, `includes_all_courses`, `included_category_ids`, `included_course_ids`, `live_sessions_included` (bool), `purchase_discount_pct`, `allow_one_time` (annual paid upfront), `is_active`, `sort_order` | Razorpay plans are created per price; changing a price makes a new plan |
| `subscriptions` | `id`, `user_id`, `plan_id`, `status` (`created` / `authenticated` / `active` / `pending` / `halted` / `cancelled` / `completed` / `expired`), `provider_subscription_id`, `current_period_start`, `current_period_end`, `cancel_at_period_end`, `cancelled_at`, `grace_until`, `is_one_time` | mirrors Razorpay states |
| `subscription_invoices` | `id`, `subscription_id`, `order_id` (each renewal creates a paid order for invoicing), `period_start`, `period_end`, `provider_invoice_id`, `provider_payment_id` | |

`orders.order_type` gains `subscription_initial` and `subscription_renewal`.

## Membership state rule

`membership.active_for(user, now)`: a subscription where `status in (active, authenticated)` and `now < current_period_end`, **or** `status in (pending, halted)` and `now < grace_until` (default grace 3 days, FR-SUB-03), **or** `cancel_at_period_end` and `now < current_period_end` (FR-SUB-04).

## API

| Method & path | Auth | Purpose |
|---|---|---|
| `GET /api/memberships/plans` | public | plans for the pricing page |
| `POST /api/memberships/subscribe` | `verified_user` | `{plan_id, billing, one_time?}` → creates a Razorpay subscription (or a normal order for one-time annual) and returns checkout params (`subscription_id` for Razorpay Checkout) |
| `GET /api/me/membership` | user | current plan, status, next billing date, benefits, cancel state |
| `POST /api/me/membership/cancel` | user | cancel at period end |
| `POST /api/me/membership/resume` | user | undo cancel before period end |
| `GET /api/admin/memberships/plans` / `POST` / `PATCH` | `settings.manage` | plan admin (creates Razorpay plan on save) |
| `GET /api/admin/subscriptions` | `order.view` | subscriber list with status filters (FR-ADM-17) |
| `POST /api/admin/subscriptions/{id}/extend` | `order.manage` | goodwill extension with reason |

## Backend steps

1. Migrations; extend `access.can_view_lesson` with the membership rule and add tests before anything else.
2. **Razorpay plans:** on plan save, `client.plan.create({period: "monthly", interval: 1 | 3, item: {name, amount, currency: "INR"}})` (annual = `yearly`, interval 1). Store `razorpay_plan_id`. Plans are immutable at Razorpay; a price change creates a new plan and existing subscribers keep the old one.
3. **Subscribe:** `client.subscription.create({plan_id, customer_notify: 1, total_count: <periods, e.g. 120 monthly>, notes: {user_id, plan_code}})`. Create `subscriptions` (`created`). Frontend opens Checkout with `subscription_id`; the learner sets up the UPI Autopay or card mandate.
4. **Subscription webhooks** (module 07 pipeline, deduped): map `subscription.authenticated`, `subscription.activated`, `subscription.charged`, `subscription.pending`, `subscription.halted`, `subscription.cancelled`, `subscription.completed`.
   - `charged`: create a `subscription_renewal` (or `initial`) order marked paid with an invoice (reuse module 07 fulfilment minus enrolments), a `subscription_invoices` row, and move `current_period_*` forward. Clear `grace_until`.
   - `pending` (charge failed, Razorpay retrying): set `grace_until = now + 3 days`; email "Payment failed, update your payment method" (dunning).
   - `halted` (retries exhausted): keep access until `grace_until`, then expire; email.
   - `cancelled` / `completed`: status updated; access continues to `current_period_end`.
5. **Cancel:** `client.subscription.cancel(id, {cancel_at_cycle_end: 1})`; set `cancel_at_period_end`. Resume = Razorpay doesn't support un-cancelling a cancelled subscription, so resume is only possible before the cancel call is sent: implement "cancel" as a local flag plus a beat task that sends the Razorpay cancel 24 h before period end. Resume clears the flag.
6. **Reminders** (beat, daily): renewal reminder 7 days and 1 day before `current_period_end` for annual and quarterly plans (FR-SUB-03); "membership ended" on expiry with a renew link.
7. **One-time annual:** a normal module 07 order with product type `membership_plan`; on fulfilment create a subscription with `is_one_time = true`, period one year, no auto-renew.
8. **Purchase discount benefit:** module 07 pricing applies `purchase_discount_pct` for active members on non-included products before coupons. Coupons stack only if the coupon allows sale items.
9. **Live sessions benefit:** module 09 eligibility gains `access = membership` and "included for members" checks.
10. **Expiry task** (hourly): subscriptions past `current_period_end` (and past grace) → `expired`.
11. **Reports:** MRR = sum of active subscriptions normalised to monthly; churn = cancellations + halts per month (feeds module 20).

## Frontend steps

1. **Pricing page** (`/pricing`): plan cards with monthly/annual toggle, features, "Most popular" on one plan, FAQ (cancel anytime, what happens to progress). CTA → subscribe flow.
2. **Subscribe flow:** billing form (reuse checkout) → Razorpay Checkout in subscription mode → status page polling `GET /api/me/membership` until `active`.
3. **Course pages:** "Included in Pro membership" badge; for members, the price box becomes "Start learning (included)".
4. **`/account` → Membership:** plan, status, next charge date and amount, payment method note, Cancel (with retention message and confirmation) / Resume, invoices list.
5. **Dunning banner** in `AppLayout` when status is `pending`/`halted`: "Your payment failed. Update your payment method by <grace date> to keep access." (Razorpay sends the learner a link to update the mandate; also link to support.)
6. **Admin:** plan editor (with warning that price changes create a new plan), subscriber list with status pills, detail showing renewal history and webhook events.

## Tests

- Access: member can open an included course without purchase; non-included course denied; after expiry denied; progress retained and restored on renewal.
- Grace: `pending` keeps access until `grace_until`, then not.
- `cancel_at_period_end`: access until period end; the Razorpay cancel is sent by the beat task once.
- `charged` webhook twice → one renewal order and invoice.
- Purchase discount applies only to non-included products and only for active members.
- Plan price change creates a new Razorpay plan; existing subscriptions unchanged.

## Done when
- [ ] In Razorpay test mode, a learner subscribes monthly with UPI Autopay, gets access to included courses, a renewal charge creates an invoice, a simulated failure triggers grace and dunning email, cancellation keeps access until period end
- [ ] Pricing page compares courses, bundles and plans
- [ ] Admin sees subscribers and MRR
