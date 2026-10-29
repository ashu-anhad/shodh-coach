# 14 · Refunds and credit notes

**Phase:** post-launch, first priority (P1 deferred from the MVP). Target: month 2.
**Goal:** learners request refunds from their order history; eligibility is checked against the policy automatically; finance approves; the refund runs through the payment provider or as platform credit; access is revoked; a GST credit note is issued.
**BRD:** FR-REF-01 to -04, -06; FR-PAY-13 (credits, partial); BR-03; FR-ADM-15; FR-RPT-02 (credit notes in GST report)
**Replaces:** the interim "Mark refunded" admin action in module 11.

## Scope

| In | Deferred |
|---|---|
| Learner refund request with reason, automatic eligibility check, finance approval queue, full and partial refunds via provider, refund to platform credit, access revocation, credit notes (numbered, PDF), refund webhooks, refund emails, wallet balance usable at checkout | Instalment refunds, chargeback/dispute handling UI (handle in Razorpay dashboard), international refunds |

## Policy configuration (BR-03, values pending Q-05)

Stored in `business_settings.refund_policy` (jsonb) so finance can change it without a deploy:

| Setting | Proposed default |
|---|---|
| `window_days` | 7 days from `paid_at` |
| `max_consumed_pct` | 20% of course lessons completed (per item) |
| `blocked_if_certificate` | true |
| `live_workshop_after_start` | not refundable |
| `mentoring_notice_hours` | 24 (module 17) |
| `membership_window_days` | 7 (module 15) |

Bundles: consumption = completed lessons across all bundle courses ÷ total lessons.

## Data model

| Table | Key columns | Notes |
|---|---|---|
| `refund_requests` | `id`, `order_id`, `user_id`, `items` (jsonb: order item IDs + requested amounts), `reason_code` (`not_as_expected`, `bought_by_mistake`, `technical_issue`, `duplicate`, `other`), `reason_text`, `eligibility` (jsonb: result per rule), `status` (`requested` / `approved` / `rejected` / `processing` / `completed` / `failed`), `method` (`original` / `credit`), `decided_by`, `decided_at`, `decision_note` | |
| `refunds` (exists from module 11) | add `refund_request_id`, `provider_refund_id`, `status` (`pending` / `processed` / `failed`), `method`, `amount_paise` | one request may produce one refund per payment |
| `credit_notes` | `id`, `credit_note_no` (sequential per FY, e.g. `OA/CN/2026-27/000012`), `invoice_id`, `refund_id`, `issued_at`, `taxable_paise`, `cgst_paise`, `sgst_paise`, `igst_paise`, `total_paise`, `lines` (jsonb), `pdf_s3_key` | FR-REF-06 |
| `credit_note_series` | `financial_year`, `next_number` | locked like `invoice_series` |
| `wallet_accounts` | `user_id` (PK), `balance_paise` | |
| `wallet_transactions` | `id`, `user_id`, `amount_paise` (+/-), `type` (`refund_credit`, `order_payment`, `admin_adjustment`, `referral_reward`), `ref_id`, `created_at`, `expires_at` | balance is the sum; ledger is append-only |

## API

| Method & path | Auth | Purpose |
|---|---|---|
| `GET /api/orders/{order_no}/refund-eligibility` | owner | per item: eligible, reasons, refundable amount |
| `POST /api/orders/{order_no}/refund-requests` | owner | `{items, reason_code, reason_text, method}` |
| `GET /api/me/refund-requests` | user | status tracking |
| `GET /api/me/wallet` | user | balance + ledger |
| `GET /api/admin/refund-requests` | `order.manage` | queue with filters (status, age) |
| `POST /api/admin/refund-requests/{id}/approve` | `order.manage` | `{amount_overrides?, method, note}` |
| `POST /api/admin/refund-requests/{id}/reject` | `order.manage` | `{note}` (required) |
| `POST /api/admin/orders/{order_no}/refund` | `order.manage` | staff-initiated refund without a learner request (goodwill, duplicate payment) |
| `GET /api/credit-notes/{no}/pdf` | owner / `order.view` | PDF |

## Backend steps

1. Migrations; move existing `refunds` rows (from "Mark refunded") into the new shape with `method = original`, `status = processed`.
2. **Eligibility service** `refund_eligibility(order, item, now)` returns `{eligible, amount_paise, failed_rules[]}`. Rules from the policy table. Pure function, unit-tested per rule.
3. **Request:** create `refund_requests` with the eligibility snapshot. Ineligible requests are still allowed (marked ineligible) so finance can make exceptions. Email the learner "Refund request received" and finance a notification.
4. **Approve** (one transaction, then side effects):
   1. Lock the order. Status `approved` → `processing`.
   2. For `original`: call `provider.refund(payment_id, amount, notes={refund_request_id})`; store `provider_refund_id`, refund `pending`.
   3. For `credit`: add a `wallet_transactions` credit; refund `processed` immediately.
   4. Revoke access for refunded items via `enrolment.revoke(source="purchase", source_ref_id=order_item_id)` (FR-REF-04). Bundle items revoke each course grant.
   5. Issue the credit note: lock `credit_note_series`, compute tax split in proportion to the original invoice lines, create the row, enqueue PDF render.
   6. Order status → `refunded` or `partially_refunded`.
5. **Refund webhooks:** handle `refund.processed` and `refund.failed` through the module 07 webhook pipeline (same dedupe). `processed` → refund `processed`, request `completed`, email learner with credit note. `failed` → request `failed`, alert finance; access stays revoked until resolved manually.
6. **Coupon usage:** a fully refunded order releases its coupon redemption (decrement `times_used`) so per-user limits don't punish refunds.
7. **Wallet at checkout:** module 07 pricing gains `use_wallet: bool`; wallet covers up to the total; debit `wallet_transactions` inside the fulfilment transaction; the invoice still shows the full value (credit is a payment method, confirm with CA).
8. **Instructor revenue** (module 22, later): refunds reverse the revenue share entry.

## Frontend steps

1. **Order detail:** "Request refund" button when any item is eligible (or "Not eligible: reason" with a contact-support link). Dialog: select items, reason, method (original payment / One Academy credit), summary of amount and the access-removal warning.
2. **`/orders`:** refund status pill per order; credit note download.
3. **`/account` → Wallet:** balance and history.
4. **Admin refund queue:** table (age, learner, amount, eligibility badges, reason); detail drawer with order, consumption details per course, eligibility rules passed/failed; Approve (with optional amount override and method) / Reject (note required). SLA highlight when older than 3 days.
5. **Checkout:** "Use ₹X credit" toggle when a balance exists.

## Tests

- Each eligibility rule (window, consumption, certificate, live after start) passes and fails at its boundary.
- Approve to original: provider called once with the right amount; access revoked; credit note numbered and tax split matches the invoice proportion; repeated approve is a no-op.
- Partial refund of one bundle item leaves other items' access.
- `refund.failed` webhook marks the request failed and alerts.
- Credit note numbering is sequential under concurrency and resets each FY.
- Wallet: credit, then spend at checkout; balance never goes negative; concurrent spends are serialised.
- Coupon redemption released after a full refund.

## Done when
- [ ] A learner requests a refund inside the policy, finance approves, money returns in Razorpay test mode, access disappears, a credit note PDF arrives by email
- [ ] The GST summary export includes credit notes as negative values
- [ ] The "Mark refunded" interim action is removed
