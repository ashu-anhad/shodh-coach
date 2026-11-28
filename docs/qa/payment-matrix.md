# Payment test matrix

Phase B4 (commerce). Every case below has an **automated test** that runs on every `npm run check` against an in-memory PostgreSQL and the mock gateway (`src/server/commerce/commerce.test.ts`, describe "payment matrix"). The manual run below repeats the cases on **staging with Razorpay test mode**, and P1, P3 and P11 again on production with a ₹1 test product (refund it afterwards).

**Test data:** take test card numbers and test UPI IDs for success and failure from Razorpay's current test-mode documentation. Don't hard-code them here; they change.

**Before starting**
- [ ] Staging settings: `PAYMENT_PROVIDER=razorpay`, `RAZORPAY_KEY_ID` (`rzp_test_...`), `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`
- [ ] Razorpay dashboard (test mode): payments set to **auto-capture**; a webhook to `https://staging.<domain>/api/webhooks/razorpay` with the same secret and the events `payment.captured`, `payment.failed`, `order.paid`, `refund.processed`
- [ ] The job endpoint `/api/jobs/run` is called every minute (it runs the pending-order sweep every 2 minutes and membership renewals hourly)
- [ ] A test course priced ₹499 and a test bundle exist; coupons `TEST10` (10%), `FREE100` (100%), `ONEUSE` (usage limit 1)
- [ ] Two verified test learner accounts (A billing in the seller's state, B in another state)
- [ ] A finance account open on `/admin/orders`

**How to record:** fill Result (Pass / Fail), the order number, date and initials. Link a GitHub issue for any failure.

| # | Case | Steps | Expected | Automated test | Result | Order no | Date / by |
|---|---|---|---|---|---|---|---|
| P1 | Card success | A buys course, pays with success test card | Status page shows paid within ~5 s; course in My Learning; one invoice with CGST+SGST; one confirmation email | P1 | | | |
| P2 | Card failure, then retry | A pays with failure test card, then retries on the same order with success card | Failure message shown; order stays pending; retry succeeds on the same gateway order; one invoice | P2 | | | |
| P3 | UPI success | B buys course with success test UPI ID | Paid; invoice shows IGST | P3 | | | |
| P4 | UPI failure | B pays with failure test UPI ID | Pending with error; no access | P4 | | | |
| P5 | Abandon checkout | A opens checkout and closes it | Order pending; after 30 min status `expired`; no access; no email | P5 | | | |
| P6 | Duplicate webhook | Resend a delivered `payment.captured` from the Razorpay dashboard | Webhook stored once (`webhook_events`), the repeat answered as duplicate; still one enrolment and one invoice | P6 | | | |
| P7 | Missed webhook | Disable the webhook, pay as A, close the window before it returns | The pending-order sweep (or "Check payment status", or "Reconcile now" in admin) asks Razorpay and fulfils the order | P7 | | | |
| P8 | Forged webhook | `curl` a `payment.captured` body with a wrong `X-Razorpay-Signature` | HTTP 400; nothing changes | P8 | | | |
| P9 | 100% coupon | A applies `FREE100` | No Razorpay checkout; access granted; no invoice | P9 | | | |
| P10 | Coupon exhausted mid-checkout | A applies `ONEUSE` in the cart; B completes a purchase with `ONEUSE`; A clicks Pay | A gets `coupon_exhausted` on order creation, not after paying | P10 | | | |
| P11 | GST split | Compare invoices from P1 (same state) and P3 (other state) | P1: CGST + SGST equal halves; P3: IGST only; totals equal the price paid | P11 | | | |
| P12 | Buyer GSTIN | A buys with a valid-format GSTIN in billing | GSTIN printed on invoice | P12 | | | |
| P13 | Two tabs, one order | Open the same pending order's checkout in two tabs and pay in both | One fulfilment; the second payment is listed as "needs refund" in admin for a manual refund | P13 | | | |
| P14 | Forged client callback | `POST /api/orders/<id>/verify` with a made-up payment id or signature | No access granted; order stays pending | P14 | | | |
| P15 | Bundle purchase | A buys the bundle | Every course in the bundle appears; one invoice with the bundle line | P15 | | | |
| P16 | Already owned | A (owning the course) adds it to cart again | Warning shown; not charged | P16 | | | |

Also automated: the webhook, the browser callback and the sweep reporting the same payment at once fulfil it once; a payment of the wrong amount is never fulfilled; invoice numbers have no gaps; refunds (credit note, access taken back, one gateway refund), memberships (renewal order, grace, restore, expiry), offline payments, and the HTTP routes with cookies and CSRF.

**Sign-off**

- [ ] All cases pass on staging
- [ ] Invoices and a credit note from P1, P3 and P12 reviewed by the CA
- [ ] Production ₹1 check of P1, P3, P11 done and refunded

Signed off by: ____________ Date: ____________
