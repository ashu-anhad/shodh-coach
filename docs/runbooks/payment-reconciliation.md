# Runbook: payment reconciliation

**Use when:**
- a learner says "I paid but I don't have access";
- "Payments needing a refund" appears on Admin, Orders, or `npm run db:verify` warns about flagged payments;
- Razorpay webhooks were failing (wrong secret, outage) or the scheduler stopped;
- after a database restore ([`restore.md`](restore.md)).

**Principle:** Razorpay is the source of truth for money captured; our database is the source of truth for access. Reconciling makes the second match the first. Everything below is safe to repeat: an order is fulfilled at most once (the order row is locked), and webhook events are de-duplicated by id.

## What the system does on its own

- The browser confirms the payment with the server right after checkout (signature checked, then the gateway asked).
- Razorpay's webhook (`/api/webhooks/razorpay`) confirms it again; repeats are ignored.
- The `orders.expire` job (every 2 minutes) asks Razorpay about unpaid orders and fulfils any that were captured; after 30 minutes unpaid orders expire.
- A payment captured **after** its order expired is still fulfilled when it is seen.
- A payment that would give nothing new (paid twice, or for an order that was replaced) is **flagged** `needs_refund`; a captured amount that differs from the order total is flagged `amount_mismatch` and never fulfilled.

All of this needs the scheduler running (`npm run db:schedule -- --status`).

## A. One learner reports a problem

1. Ask them to press **Check payment status** on the order page (Orders, the order). It asks the gateway again.
2. If that does not fix it: Admin, Orders, search their email, order number or `pay_...` id, open the order.

| What you see | Meaning | Action |
|---|---|---|
| Paid, access present | Fine | check they are logged into the right account (Google sign-in with another email is common) |
| Pending, expired or failed, but Razorpay shows the payment captured | Confirmation was missed | **Reconcile now**: asks Razorpay and fulfils; audited |
| Pending or failed, Razorpay shows failed or nothing | The payment did not go through | tell them no money was taken (a debit reverses on its own within days); they can pay again |
| No order, but they have a `pay_...` id | Paid outside a known order | find it in the Razorpay dashboard; if real, **Record offline payment** with the `pay_...` id as reference, or refund it |
| The payment is listed under "Payments needing a refund" | Paid twice, or after a replaced order | refund that payment in the Razorpay dashboard, then **Mark refunded** with the refund id |

3. Reply to the learner with what happened and what you did.

## B. Webhook outage or scheduler stopped (many orders)

1. Fix the cause: the webhook URL (`https://www.shodhcoach.com/api/webhooks/razorpay`) and `RAZORPAY_WEBHOOK_SECRET` in Vercel match the Razorpay dashboard; the scheduler runs (`npm run db:schedule -- --status`, replies 200).
2. In the Razorpay dashboard (Webhooks, the endpoint), **retry the failed deliveries** for the outage window. Repeats are safe.
3. In Razorpay, list payments captured in the window. For each, the order (`notes` hold our order number) should be Paid in Admin, Orders; if not, open it and press **Reconcile now**.
4. `npm run db:verify`: no FAIL lines; handle any "payments flagged for a refund" as in A.
5. Learners fulfilled late get the normal confirmation email. For a long outage, consider a short apology email.

## C. Amount mismatch

The order is **not** fulfilled. Open the order and compare its total with the captured amount in Razorpay.

- Paid **more** or **less**: refund the payment in Razorpay, mark it refunded, and ask the learner to buy again (or record an offline payment if the difference was settled another way).
- Find out why (a manual payment link with a wrong amount?) and record it as a bug if the site caused it.

## D. Monthly check (finance, first working day of the month)

1. Admin, Reports: export **Sales** and **GST** for last month (CSV). Admin, Orders: export the month's orders.
2. Download the Razorpay settlement report for the same month.
3. Match: every captured Razorpay payment has a paid (or refunded) order or a refund; every paid online order has a captured payment (offline and free orders have none).
4. Resolve each difference with section A. Check "Payments needing a refund" is empty.
5. Send the GST register and the invoice list to the CA.
