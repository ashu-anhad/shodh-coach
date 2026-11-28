> **STALE (28 Nov 2026):** this document was written for the earlier Python/FastAPI + React stack, which has been replaced by Next.js + PostgreSQL only (BRD v2.0). Use it for requirements and business rules only. It will be rewritten for Step 2. Current plan: [`docs/frontend-plan.md`](../frontend-plan.md).

# Payment test matrix

Run on **staging with Razorpay test mode** during week 3 (module 12), and again for P1, P3 and P11 on production with a ₹1 test product (refund afterwards).

**Test data:** take test card numbers and test UPI IDs for success and failure from Razorpay's current test-mode documentation. Don't hard-code them here; they change.

**Before starting**
- [ ] `PAYMENT_PROVIDER=razorpay` on staging with test keys
- [ ] Razorpay test webhook points to `https://staging.<domain>/api/webhooks/payments/razorpay` with events `payment.captured`, `payment.failed`, `order.paid`
- [ ] A test course priced ₹499 and a test bundle exist; coupons `TEST10` (10%), `FREE100` (100%), `ONEUSE` (usage limit 1)
- [ ] Two test learner accounts (A in the seller's state, B in another state)
- [ ] Admin account open on `/admin/orders`

**How to record:** fill Result (Pass / Fail), the order number, date and initials. Link a GitHub issue for any failure.

| # | Case | Steps | Expected | Result | Order no | Date / by | Notes |
|---|---|---|---|---|---|---|---|
| P1 | Card success | A buys course, pays with success test card | Status page shows paid within ~5 s; course in My Learning; one invoice with CGST+SGST; one confirmation email | | | | |
| P2 | Card failure, then retry | A pays with failure test card, then retries on the same order with success card | Failure message shown; order stays pending; retry succeeds; one invoice | | | | |
| P3 | UPI success | B buys course with success test UPI ID | Paid; invoice shows IGST | | | | |
| P4 | UPI failure | B pays with failure test UPI ID | Pending with error; no access | | | | |
| P5 | Abandon checkout | A opens checkout and closes it | Order pending; after 30 min status `expired`; no access; no email | | | | |
| P6 | Duplicate webhook | Resend a delivered `payment.captured` from the Razorpay dashboard | Webhook logged as duplicate; still one enrolment grant and one invoice | | | | |
| P7 | Missed webhook | Stop the API container, pay as A, wait 2 min, start API; or disable the webhook temporarily | Expiry task or `Reconcile now` in admin fulfils the order; access granted | | | | |
| P8 | Forged webhook | `curl` a `payment.captured` body with a wrong `X-Razorpay-Signature` | HTTP 400; nothing changes | | | | |
| P9 | 100% coupon | A applies `FREE100` | No Razorpay checkout; access granted; no invoice | | | | |
| P10 | Coupon exhausted mid-checkout | A applies `ONEUSE` in the cart; B completes a purchase with `ONEUSE`; A clicks Pay | A gets `coupon_exhausted` on order creation, not after paying | | | | |
| P11 | GST split | Compare invoices from P1 (same state) and P3 (other state) | P1: CGST + SGST equal halves; P3: IGST only; totals equal the price paid | | | | |
| P12 | Buyer GSTIN | A buys with a valid-format GSTIN in billing | GSTIN printed on invoice | | | | |
| P13 | Two tabs, one order | Open the same pending order's checkout in two tabs and pay in both | One fulfilment; the second payment is flagged in admin for manual refund | | | | |
| P14 | Forged client callback | Call `/api/payments/razorpay/client-callback` with a made-up payment ID | No access granted; order stays pending | | | | |
| P15 | Bundle purchase | A buys the bundle | Every course in the bundle appears; one invoice with the bundle line | | | | |
| P16 | Already owned | A (owning the course) adds it to cart again | Warning shown; not charged | | | | |

**Sign-off**

- [ ] All cases pass on staging
- [ ] Invoices from P1, P3 and P12 reviewed by the CA
- [ ] Production ₹1 check of P1, P3, P11 done and refunded

Signed off by: ____________ Date: ____________
