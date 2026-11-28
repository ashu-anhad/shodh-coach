# 07 · Commerce and checkout

**Days:** 5–7 (mock provider), 11–12 (Razorpay), then testing on days 13–15
**Goal:** learners buy courses and bundles. Orders are priced on the server, payment goes through a swappable provider, access is granted only from a verified webhook, and every paid order gets a GST-compliant invoice.
**BRD:** FR-PAY-01, -02, -03, -06, -07, -08, -12 (via admin), -14; FR-PRO-01, -02; FR-REF-05; BR-01, BR-06, BR-10; NFR-09; SEC-05, SEC-06; LEG-03, LEG-05

## Scope

| In | Deferred |
|---|---|
| Client cart, buy now, server-side pricing, coupons (one per order), GST calculation, orders, payment provider interface, mock provider, Razorpay provider, webhook dedupe, fulfilment, invoice numbering and PDF, order history, status page, pending-order expiry, reconciliation, free (₹0) orders | Refunds in the app and credit notes (use the Razorpay dashboard and handle manually until added), memberships and subscriptions, EMI, international payments, wallet credits, gifting, abandoned-cart reminders, instalments (all P2 or post-launch) |

## Data model

| Table | Key columns | Notes |
|---|---|---|
| `orders` | `id`, `order_no` (unique, e.g. `SC-26-000123`), `user_id`, `status` (`pending` / `paid` / `failed` / `expired` / `cancelled` / `refunded` / `partially_refunded`), `subtotal_paise` (sum of effective prices), `discount_paise`, `total_paise`, `currency` (`INR`), `coupon_id`, `billing_name`, `billing_email`, `billing_state_code`, `billing_address`, `billing_gstin` (nullable), `provider` (`mock` / `razorpay` / `offline`), `provider_order_id`, `paid_at`, `expires_at` | |
| `order_items` | `id`, `order_id`, `product_type` (`course` / `bundle`), `product_id`, `title_snapshot`, `unit_price_paise` (effective price at purchase), `discount_paise` (allocated), `total_paise`, `gst_rate_bp`, `access_days_snapshot` | prices are snapshots; later price changes don't affect old orders |
| `payments` | `id`, `order_id`, `provider`, `provider_payment_id` (unique per provider), `status` (`created` / `authorized` / `captured` / `failed` / `refunded`), `amount_paise`, `method` (upi / card / netbanking / wallet), `error_code`, `error_description`, `raw` (jsonb) | one order may have several attempts |
| `webhook_events` | `id`, `provider` (`razorpay` / `mux` / `mock`), `event_id` (**unique with provider**), `event_type`, `payload` (jsonb), `received_at`, `processed_at`, `error` | dedupe store for all webhooks |
| `coupons` | `id`, `code` (citext, unique), `type` (`percent` / `flat`), `value` (percent × 100 or paise), `max_discount_paise`, `applies_to` (`all` / `courses` / `bundles` / `specific`), `product_ids` (uuid[]), `min_order_paise`, `starts_at`, `ends_at`, `usage_limit_total`, `usage_limit_per_user`, `first_purchase_only`, `allow_on_sale_items` (BR-06 stackable flag), `is_active`, `times_used` | |
| `coupon_redemptions` | `id`, `coupon_id`, `user_id`, `order_id` (unique), `discount_paise`, `created_at` | written when the order is paid |
| `invoices` | `id`, `invoice_no` (unique, sequential per financial year, e.g. `SC/2026-27/000045`), `order_id` (unique), `issued_at`, `seller_gstin`, `seller_state_code`, `buyer_name`, `buyer_gstin`, `place_of_supply_state_code`, `sac_code`, `taxable_paise`, `cgst_paise`, `sgst_paise`, `igst_paise`, `total_paise`, `lines` (jsonb), `pdf_s3_key` | |
| `invoice_series` | `financial_year` (PK, e.g. `2026-27`), `prefix`, `next_number` | locked `FOR UPDATE` when numbering |
| `business_settings` | single row: `legal_name`, `trade_name`, `gstin`, `state_code`, `address`, `sac_code` (default `999293`, to confirm with CA), `invoice_prefix`, `support_email`, `grievance_officer` | edited in admin (FR-ADM-20) |

## Payment provider interface

```python
class PaymentProvider(Protocol):
    name: str
    def create_order(self, order: Order) -> ProviderOrder: ...           # returns provider_order_id + checkout params for the frontend
    def verify_webhook(self, body: bytes, headers: Mapping[str, str]) -> WebhookEvent: ...  # raises InvalidSignature
    def fetch_payment(self, provider_payment_id: str) -> ProviderPayment: ...
    def fetch_order_payments(self, provider_order_id: str) -> list[ProviderPayment]: ...
    def refund(self, provider_payment_id: str, amount_paise: int, notes: dict) -> ProviderRefund: ...
```

`WebhookEvent` is normalised: `event_id`, `type` (`payment.captured` / `payment.failed` / `order.paid`), `provider_order_id`, `provider_payment_id`, `amount_paise`, `method`, `error`, `raw`.

`get_provider()` returns the class named by `settings.PAYMENT_PROVIDER`.

## API

| Method & path | Auth | Purpose |
|---|---|---|
| `POST /api/checkout/quote` | optional | `{items: [{type, id}], coupon_code?, billing_state_code?}` → lines, discount, GST breakdown, total, warnings (already owned, unavailable). Used live on the cart and checkout pages |
| `POST /api/orders` | `verified_user` | `{items, coupon_code?, billing: {name, email, state_code, address, gstin?}, accept_terms}` → `{order_no, total_paise, provider, checkout: {...}}` |
| `GET /api/orders/{order_no}` | owner | status, items, invoice link |
| `GET /api/me/orders` | user | order history (FR-PAY-08) |
| `GET /api/orders/{order_no}/invoice` | owner | 302 to presigned invoice PDF |
| `POST /api/webhooks/payments/{provider}` | public, CSRF-exempt | provider webhooks |
| `POST /api/mock-pay/{order_no}` | owner, **only when `PAYMENT_PROVIDER=mock`** | `{outcome: "success" / "failure"}`: builds a mock webhook and posts it to the real handler |
| `POST /api/payments/razorpay/client-callback` | owner | optional: records the client-side result for UX only; **never grants access** |

## Pricing rules (shared by quote and order creation)

1. Resolve each item to a published product. Drop items the user already owns with an active lifetime enrolment, and return a warning.
2. Unit price = `effective_price(product, now)` from module 04.
3. Coupon validation, with every failure returning a specific error code:
   - exists and active → `coupon_invalid`
   - inside its validity window → `coupon_expired` / `coupon_not_started`
   - total usage under limit → `coupon_exhausted`
   - per-user usage under limit (count paid redemptions) → `coupon_already_used`
   - first purchase only and the user has a paid order → `coupon_first_purchase_only`
   - order meets the minimum → `coupon_min_order`
   - at least one eligible item (`applies_to`, `product_ids`, and `allow_on_sale_items` when the item is on sale) → `coupon_not_applicable`
4. Discount: for percent coupons, `floor(eligible_subtotal × pct)` capped at `max_discount_paise`; for flat coupons, `min(value, eligible_subtotal)`. Allocate the discount across eligible lines in proportion to price, with rounding remainders on the last line.
5. **GST** (prices are GST-inclusive):
   - Per line: `taxable = round(total × 10000 / (10000 + rate_bp))`, `tax = total − taxable`.
   - If `billing_state_code == seller_state_code`: `cgst = floor(tax / 2)`, `sgst = tax − cgst`. Otherwise `igst = tax`.
   - Place of supply = billing state (B2C online education services). Confirm all of this with the CA (Q-06).
6. Total = sum of line totals. A ₹0 total takes the free path (step 6 below).

## Backend steps

1. Create the models and migration. Seed `business_settings` and the current `invoice_series`.
2. **Pricing service:** a pure function implementing the rules above, unit-tested heavily. Both endpoints call it so the quote always matches the charge.
3. **Order creation:**
   1. Recompute the price. Reject if any item is unavailable.
   2. Create `orders` (`pending`, `expires_at = now + 30 min`) and `order_items` in one transaction. The order number comes from a Postgres sequence formatted `SC-{yy}-{seq:06d}`.
   3. Call `provider.create_order(order)` and store `provider_order_id`.
   4. Return checkout params. For mock: `{mock: true}`. For Razorpay: `{key_id, razorpay_order_id, amount, currency, name, description, prefill: {name, email}, notes: {order_no}}`.
4. **Webhook handler** (`POST /api/webhooks/payments/{provider}`):
   1. Read the raw body. Run `provider.verify_webhook` and return 400 on a bad signature (SEC-06).
   2. Insert into `webhook_events` with `ON CONFLICT (provider, event_id) DO NOTHING`. If nothing was inserted, return 200 immediately: it's a duplicate (NFR-09).
   3. Enqueue `process_payment_event(event_row_id)` and return 200 quickly. Providers retry on slow responses.
5. **`process_payment_event` task** (idempotent):
   - Lock the order with `SELECT ... FOR UPDATE`.
   - **On `payment.captured` / `order.paid`:**
     - Upsert the payment row.
     - If the order is already `paid`, stop.
     - If the amount doesn't equal `total_paise`, flag it for manual review, alert, and stop.
     - Otherwise, in **one transaction**: set the order to `paid` and `paid_at`; for each item, call `enrolment.grant` (bundles grant every course plus a `bundle_enrolments` row); write `coupon_redemptions` and increment `times_used`; assign the invoice number (lock `invoice_series`, take `next_number`, increment) and create the `invoices` row.
     - After commit, enqueue `render_invoice_pdf(invoice_id)` and `send_order_confirmation(order_id)` (module 10).
   - **On `payment.failed`:** upsert the payment row with error details. Keep the order `pending` so the learner can retry until `expires_at`.
   - Mark `processed_at`, or store `error` and re-raise so Celery retries with backoff.
6. **Free orders:** if the total is ₹0 (100% coupon or a free product), run the same fulfilment transaction directly with `provider = "free"` and no invoice (no taxable supply).
7. **Pending-order expiry:** the beat task `expire_pending_orders` runs every 10 min and sets `pending` orders past `expires_at` to `expired`, but only after checking the provider for a captured payment (`fetch_order_payments`). If one exists, fulfil instead. This covers a missed webhook.
8. **Reconciliation:** the nightly beat task `reconcile_payments` lists yesterday's pending, failed and expired orders, asks the provider, and fulfils any that were captured. It also alerts on amount mismatches. The same logic is exposed as a CLI for incidents: `python -m app.cli reconcile-payments --since <iso> --until <iso>` prints fulfilled / still unpaid / mismatched counts (see `docs/runbooks/payment-reconciliation.md`).
9. **Invoice PDF:** render a Jinja2 HTML template to PDF with WeasyPrint. It includes seller details and GSTIN, invoice number and date, buyer name, address and GSTIN, place of supply, SAC, line items with taxable value, CGST/SGST or IGST, totals in figures and words, and "This is a computer-generated invoice." Upload to S3 at `invoices/{fy}/{invoice_no}.pdf` (FR-REF-05).
10. **Mock provider:**
    - `create_order` returns `mock_{uuid}`.
    - `verify_webhook` accepts an internal HMAC using `SECRET_KEY`.
    - `/api/mock-pay/{order_no}` builds a `payment.captured` or `payment.failed` event and posts it through the same handler. Add a `?duplicate=1` flag that sends the same event twice, to test dedupe.
    - The route is disabled (404) when the provider isn't `mock`.

### Razorpay steps (days 11–12)
1. Add `RazorpayProvider` using the official `razorpay` Python SDK with test keys:
   - `create_order`: `client.order.create({amount, currency: "INR", receipt: order_no, notes: {order_no}, payment_capture: 1})`
   - `verify_webhook`: `client.utility.verify_webhook_signature(body, headers["X-Razorpay-Signature"], RAZORPAY_WEBHOOK_SECRET)`. The event ID comes from the `x-razorpay-event-id` header.
   - Map `payment.captured`, `payment.failed` and `order.paid` to normalised events.
   - `fetch_order_payments`: `client.order.payments(provider_order_id)`
   - `refund`: `client.payment.refund(payment_id, {amount, notes})`
2. In the Razorpay dashboard (test mode), create a webhook to `https://staging.<domain>/api/webhooks/payments/razorpay` with events `payment.captured`, `payment.failed`, `order.paid` and a secret.
3. Set `PAYMENT_PROVIDER=razorpay` on staging. Mock remains the local default.
4. Run every test in module 12's payment matrix in test mode.

## Frontend steps

1. **Cart (`/cart`):** items from `useCart()` priced via `/api/checkout/quote`. Includes remove, a coupon field with inline error messages, a GST note ("Prices include 18% GST"), the total, and a Checkout button (login required, so redirect with `next`).
2. **Buy now:** adds the item and goes straight to `/checkout` (FR-PAY-01).
3. **Checkout (`/checkout`):**
   - order summary with coupon
   - billing form: name, email (pre-filled), state (dropdown of Indian states with GST codes), address, optional GSTIN with format validation
   - required terms and refund policy checkbox
   - **Pay ₹X** button
   On submit, create the order, then:
   - mock: show a test panel with "Simulate success" and "Simulate failure"
   - razorpay: load `https://checkout.razorpay.com/v1/checkout.js` once, open `new Razorpay(options)`, and in `handler` and `modal.ondismiss` navigate to the status page
4. **Status page (`/checkout/:orderNo/status`):** poll `GET /api/orders/{order_no}` every 2 s for up to 60 s:
   - `paid`: success state, invoice link, "Start learning" (clear the cart)
   - `failed` / still pending after a failure: retry button that reopens checkout for the same order while it isn't expired
   - pending after 60 s: "We're confirming your payment. You'll get an email; it usually takes under a minute." with a refresh button
5. **Orders (`/orders`, `/orders/:orderNo`):** list and detail with items, amounts, status and invoice download.

## Tests

**Pricing (unit):** each coupon error code; percent cap; flat larger than subtotal; proportional allocation sums exactly; same-state CGST/SGST split vs IGST; rounding never loses a paisa; quote equals order total.

**Fulfilment (integration):**
- Mock success → order paid, enrolments created, invoice numbered, PDF task and email task enqueued.
- The same webhook delivered twice → one fulfilment, one invoice.
- Two different events for the same order (`payment.captured` and `order.paid`) → one fulfilment.
- Amount mismatch → not fulfilled, flagged.
- Failure then success on the same order → paid.
- An expired order with a captured payment found by the expiry task → fulfilled.
- Concurrent webhooks (two threads) → one invoice number used, no gaps or duplicates.
- Invoice numbers are sequential and reset per financial year (freezegun around 1 April).
- Bundle purchase grants all courses. Buying a course already owned via a bundle shows a warning and isn't charged.

**Security:** bad webhook signature → 400; the mock-pay route returns 404 under Razorpay; a client callback alone never grants access; one user can't read another's order or invoice.

## Done when
- [ ] With the mock provider, a learner buys a course and a bundle with a coupon, gets access instantly, receives an email, and downloads a correct GST invoice
- [ ] Duplicate and out-of-order webhooks never double-fulfil
- [ ] With Razorpay test mode on staging, UPI and card success and failure paths all behave correctly
- [ ] Invoices are reviewed and approved by your CA before go-live
