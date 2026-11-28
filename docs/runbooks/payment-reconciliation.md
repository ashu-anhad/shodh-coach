> **STALE (28 Nov 2026):** this document was written for the earlier Python/FastAPI + React stack, which has been replaced by Next.js + PostgreSQL only (BRD v2.0). Use it for requirements and business rules only. It will be rewritten for Step 2. Current plan: [`docs/frontend-plan.md`](../frontend-plan.md).

# Runbook: payment reconciliation

**Use when:**
- a learner says "I paid but I don't have access"
- an `admin.alert` email reports an amount mismatch or unfulfilled captured payments
- webhooks were down (API outage, wrong secret, Razorpay incident)
- after a database restore (`restore.md`)

**Principle:** Razorpay is the source of truth for whether money was captured. Our database is the source of truth for access. Reconciliation makes the second match the first.

## A. One learner reports a problem

1. **Find the order:** `/admin/users` → search the learner's email → Orders tab. Or ask for the Razorpay payment ID (`pay_...`) from their bank SMS or Razorpay receipt email and search `/admin/orders`.
2. **Read the order detail:** status, payment attempts, webhook events timeline.

| What you see | Meaning | Action |
|---|---|---|
| Order `paid`, enrolment present | Access is fine | check they're logged into the right account (maybe they used Google with another email) |
| Order `pending` / `expired`, payment attempt `captured` or none recorded | Webhook missed or failed | click **Reconcile now**. It asks Razorpay and fulfils if captured. Confirm access appears |
| Order `pending`, payment `failed` | Payment really failed | tell the learner no money was taken (or it will auto-reverse per their bank) and share a retry link |
| No order found, but they have a `pay_...` ID | Paid against an order we can't match | look up the payment in the Razorpay dashboard: its `notes.order_no` names our order. If truly orphaned, record an offline order (`/admin/orders` → Record offline payment, reference = `pay_...`) |
| Two captured payments for one order | Paid twice (two tabs) | keep one; refund the other in the Razorpay dashboard; record it with **Mark refunded** without revoking access |

3. Reply to the learner with what happened and what you did.

## B. Webhook outage (many orders)

1. Fix the cause first: API up, `RAZORPAY_WEBHOOK_SECRET` correct, webhook URL right in the Razorpay dashboard.
2. **Re-send failed webhooks:** in the Razorpay dashboard, view failed webhook deliveries for the outage window and retry them. Duplicates are safe (deduplicated by event ID).
3. **Run reconciliation for the window** from a one-off task:
   ```bash
   aws ecs run-task --cluster one-academy --launch-type FARGATE --task-definition worker:<rev> \
     --overrides '{"containerOverrides":[{"name":"worker","command":["python","-m","app.cli","reconcile-payments","--since","2026-11-20T06:00:00Z","--until","2026-11-20T09:00:00Z"]}]}' \
     --network-configuration "awsvpcConfiguration={subnets=[<private-subnets>],securityGroups=[<ecs-sg>],assignPublicIp=DISABLED}"
   ```
   The command checks every order created in the window that isn't `paid`, asks Razorpay for its payments, fulfils captured ones and prints a summary (fulfilled, still unpaid, mismatched).
4. Check `/admin/orders` filtered to the window: no orders left `pending` with a captured payment.
5. Learners fulfilled late get the normal confirmation email. Consider a short apology email for long outages.

## C. Amount mismatch alert

Captured amount differs from the order total. The order is **not** fulfilled automatically.

1. Open the order. Compare `total_paise` with the captured amount in the Razorpay dashboard.
2. Likely causes: a price change between order creation and payment (shouldn't happen, since the order snapshots prices), or a manual payment link with the wrong amount.
3. If the learner paid **more**: fulfil with **Reconcile now → Force fulfil** (requires `order.manage` and a reason; audited) and refund the difference in the Razorpay dashboard.
4. If the learner paid **less**: don't fulfil. Refund in full and ask them to buy again, or collect the difference and record an offline payment.
5. File a bug (S1) to find out why the mismatch happened.

## D. Monthly check (finance, first working day of the month)

1. Export last month's orders (`/admin/exports/orders.csv`) and the GST summary.
2. Download the Razorpay settlement report for the same month.
3. Match: every captured Razorpay payment has a `paid` (or refunded) order; every `paid` order has a captured payment (except `offline` and `free`).
4. List differences and resolve each with section A.
5. Share the GST summary and invoice register with the CA.
