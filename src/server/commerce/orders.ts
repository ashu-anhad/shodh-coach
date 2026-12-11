import { and, eq, inArray, isNotNull, lte, or, sql } from "drizzle-orm";

import { AppError } from "~/lib/errors";
import { DEFAULT_GST_BP, quote, validateBilling, type BillingInput, type CheckoutItem, type Quote } from "~/lib/pricing";
import { recordAudit } from "../audit";
import type { Db } from "../db/client";
import { rowsOf } from "../db/rows";
import * as t from "../db/schema";
import { errorFields, log } from "../log";
import type { PaymentEvent, PaymentProvider, ProviderPayment } from "../providers/types";
import { fulfil } from "./fulfil";
import { insertOrder, mail, PENDING_MINUTES, rupees, type NewItem } from "./ledger";
import { couponHeld, loadOrders, pricingState, siteSettings, type OrderDto, type Wanted } from "./state";

const MIN = 60_000;
const DECLINED = "Your bank declined the payment. No money was taken. You can try again.";

export function wantedFor(items: CheckoutItem[], couponCode?: string): Wanted {
  const ids = (type: string) => items.filter((i) => i.type === type).map((i) => i.id);
  return { courseIds: ids("course"), bundleIds: ids("bundle"), sessionIds: ids("session"), bookingIds: ids("mentoring"), couponCode };
}

export type QuoteDto = Omit<Quote, "coupon"> & { coupon?: { code: string } };

/** The buyer's unpaid orders for any of the same items: a new checkout replaces them, so a retry holds nothing twice. */
async function replacedBy(db: Db, userId: string, items: CheckoutItem[]): Promise<string[]> {
  if (!items.length) return [];
  const rows = await db.selectDistinct({ id: t.orders.id }).from(t.orders).innerJoin(t.orderItems, eq(t.orderItems.orderId, t.orders.id))
    .where(and(eq(t.orders.userId, userId), eq(t.orders.status, "pending"), or(...items.map((i) => and(eq(t.orderItems.type, i.type), eq(t.orderItems.refId, i.id))))));
  return rows.map((r) => r.id);
}

/** The price the server will charge, for the cart and checkout pages. Coupon details beyond the code stay on the server. */
export async function quoteFor(db: Db, userId: string | null, items: CheckoutItem[], couponCode: string | undefined, now = new Date()): Promise<QuoteDto> {
  const replacing = userId ? await replacedBy(db, userId, items) : [];
  const q = quote(await pricingState(db, userId, { ...wantedFor(items, couponCode), replacing }, now), userId, items, couponCode, now);
  return { ...q, coupon: q.coupon ? { code: q.coupon.code } : undefined };
}

export async function orderFor(db: Db, orderId: string, userId?: string): Promise<OrderDto> {
  const [o] = await loadOrders(db, and(eq(t.orders.id, orderId), userId ? eq(t.orders.userId, userId) : undefined));
  if (!o) throw new AppError("not_found", "Order not found.", 404);
  return o;
}

const itemsOf = (q: Quote): NewItem[] => q.lines.map((l) => ({ type: l.type, id: l.id, title: l.title, billing: l.billing, unitPaise: l.unitPaise, discountPaise: l.discountPaise, totalPaise: l.totalPaise, gstRateBp: l.gstRateBp }));

/**
 * Creates the order (FR-PAY-02). Prices, coupon rules and ownership are worked out here from the database; nothing the
 * browser says about money is used. The coupon row is locked while the order is written, so its last use goes to one
 * buyer only (a coupon used up meanwhile fails here, before paying). A zero total completes at once with no invoice.
 */
export async function createOrder(db: Db, userId: string, input: { items: CheckoutItem[]; couponCode?: string; billing: BillingInput }, now = new Date()): Promise<OrderDto> {
  const [user] = await db.select().from(t.users).where(eq(t.users.id, userId)).limit(1);
  if (!user) throw new AppError("unauthenticated", "Log in to continue.", 401);
  if (!user.emailVerified) throw new AppError("email_unverified", "Verify your email before buying. Check your inbox or use Resend in the banner.", 403);
  const problem = validateBilling(input.billing);
  if (problem) throw new AppError("invalid_billing", problem, 422);
  const couponCode = input.couponCode?.trim() || undefined;
  const { acceptTerms: _terms, ...billing } = input.billing;
  void _terms;

  const id = await db.transaction(async (tx) => {
    if (couponCode) await tx.execute(sql`select id from coupons where lower(code) = lower(${couponCode}) for update`);
    const replacing = await replacedBy(tx, userId, input.items);
    const state = await pricingState(tx, userId, { ...wantedFor(input.items, couponCode), replacing }, now);
    const q = quote(state, userId, input.items, couponCode, now);
    if (q.couponError) throw new AppError(q.couponError.code, q.couponError.message, 422);
    if (q.coupon) {
      // The shared rules count paid orders; the buyer's own unpaid orders holding the coupon count here too.
      const mineHeld = await couponHeld(tx, q.coupon.code, { userId, except: replacing }, now);
      const minePaid = state.orders.filter((o) => o.couponCode === q.coupon!.code && (o.status === "paid" || o.status === "partially_refunded")).length;
      if (q.coupon.perUserLimit !== undefined && minePaid + mineHeld >= q.coupon.perUserLimit) throw new AppError("coupon_user_limit", "You have already used this coupon.", 422);
      if (q.coupon.firstPurchaseOnly && mineHeld > 0) throw new AppError("coupon_first_only", "This coupon is only for your first purchase.", 422);
    }
    if (!q.lines.length) throw new AppError("empty_cart", q.notices[0] ?? "There is nothing to buy. Everything in your cart is already yours.", 422);
    for (const l of q.lines.filter((x) => x.type === "session")) {
      const s = state.sessions.find((x) => x.id === l.id)!;
      if (!(s.pricePaise && s.pricePaise > 0)) throw new AppError("not_for_sale", `“${s.title}” has no ticket price. Register from the session page.`, 422);
      if (s.capacity && s.registered >= s.capacity) throw new AppError("session_full", `“${s.title}” is full.`, 409);
    }
    const membership = q.lines.find((l) => l.type === "membership");
    if (membership) {
      const [sub] = await tx.select().from(t.subscriptions).where(eq(t.subscriptions.userId, userId)).limit(1);
      if (sub && sub.status === "active" && !sub.cancelAtPeriodEnd && sub.planId === membership.id && sub.currentPeriodEnd > now) throw new AppError("already_member", "You already have this membership.", 409);
    }
    if (replacing.length) await tx.update(t.orders).set({ status: "expired", failureReason: "Replaced by a newer order." }).where(and(inArray(t.orders.id, replacing), eq(t.orders.status, "pending")));

    const order = await insertOrder(tx, { userId, kind: "checkout", items: itemsOf(q), billing, couponCode: q.coupon?.code, expiresAt: new Date(now.getTime() + PENDING_MINUTES * MIN), now });
    if (order.totalPaise === 0) await fulfil(tx, order.id, { method: "free" }, now);
    return order.id;
  });
  return orderFor(db, id);
}

/** A free course: enrolled at once, with a zero order so it shows in the order history, and no invoice. */
export async function enrolFreeCourse(db: Db, userId: string, courseId: string, now = new Date()): Promise<void> {
  const [course] = await db.select().from(t.courses).where(and(eq(t.courses.id, courseId), eq(t.courses.status, "published"))).limit(1);
  if (!course) throw new AppError("not_found", "Course not found.", 404);
  if (course.pricePaise > 0) throw new AppError("not_free", "This course is not free.", 422);
  const [user] = await db.select().from(t.users).where(eq(t.users.id, userId)).limit(1);
  const tax = (await siteSettings(db)).tax;
  await db.transaction(async (tx) => {
    const held = rowsOf(await tx.execute(sql`select 1 from enrolments where user_id = ${userId} and course_id = ${courseId} and status = 'active' and (expires_at is null or expires_at > ${now.toISOString()}::timestamptz) for update`));
    if (held.length) return;
    const order = await insertOrder(tx, { userId, kind: "free", items: [{ type: "course", id: course.id, title: course.title, unitPaise: 0, discountPaise: 0, totalPaise: 0, gstRateBp: course.gstRateBp }], billing: { name: user.fullName, email: user.email, stateCode: tax.stateCode, address: "Not needed for a free course" }, expiresAt: null, now });
    await fulfil(tx, order.id, { method: "free" }, now);
  });
}

// ---- Paying through the gateway ----

export interface CheckoutParams { provider: PaymentProvider["name"]; keyId: string; providerOrderId: string; amountPaise: number; orderNo: string; name: string; email: string; description: string }

/** The gateway order for one of our orders: created once and reused, so retries after a failure pay the same order (P2). */
async function gatewayOrder(db: Db, provider: PaymentProvider, order: OrderDto): Promise<string> {
  // One gateway order per order, even if "Pay" is pressed twice at once (two tabs, a double click): the second call waits and reuses it.
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`gateway_order:${order.id}`}))`);
    const [existing] = await tx.select({ providerOrderId: t.payments.providerOrderId }).from(t.payments).where(and(eq(t.payments.orderId, order.id), eq(t.payments.status, "created"), eq(t.payments.provider, provider.name))).limit(1);
    if (existing?.providerOrderId) return existing.providerOrderId;
    const { providerOrderId } = await provider.createOrder({ amountPaise: order.totalPaise, receipt: order.orderNo, notes: { orderNo: order.orderNo } });
    await tx.insert(t.payments).values({ orderId: order.id, provider: provider.name, providerOrderId, status: "created", amountPaise: order.totalPaise });
    return providerOrderId;
  });
}

export async function startPayment(db: Db, provider: PaymentProvider, userId: string, orderId: string, now = new Date()): Promise<CheckoutParams> {
  const order = await orderFor(db, orderId, userId);
  if (order.status === "paid") throw new AppError("already_paid", "This order is already paid.", 409);
  if (order.status !== "pending" || (order.expiresAt && new Date(order.expiresAt) <= now)) throw new AppError("not_payable", "This order can't be paid any more. Start again from your cart.", 409);
  const providerOrderId = await gatewayOrder(db, provider, order);
  return { provider: provider.name, keyId: provider.publicKey(), providerOrderId, amountPaise: order.totalPaise, orderNo: order.orderNo, name: order.billing.name, email: order.billing.email, description: order.items.map((i) => i.title).join(", ").slice(0, 250) };
}

async function orderOfGatewayOrder(db: Db, providerOrderId: string) {
  const [p] = await db.select({ orderId: t.payments.orderId, provider: t.payments.provider }).from(t.payments).where(and(eq(t.payments.providerOrderId, providerOrderId), eq(t.payments.status, "created"))).limit(1);
  return p ?? null;
}

export type CaptureResult = "fulfilled" | "duplicate" | "extra_payment" | "amount_mismatch" | "unknown_order";

/**
 * A payment the gateway says is captured, from whichever source reports it first (webhook, browser callback, reconciliation).
 * Safe to repeat: the same payment twice changes nothing. A second, different payment for an order that is already paid
 * (two tabs, P13) is kept and flagged for a manual refund, and a wrong amount is never fulfilled.
 */
export async function capturePayment(db: Db, provider: PaymentProvider["name"], p: { providerOrderId: string; providerPaymentId: string; amountPaise: number; method?: string }, now: Date): Promise<CaptureResult> {
  return db.transaction(async (tx) => {
    const link = await orderOfGatewayOrder(tx, p.providerOrderId);
    if (!link) return "unknown_order";
    const [order] = await tx.select().from(t.orders).where(eq(t.orders.id, link.orderId)).for("update").limit(1);
    const [seen] = await tx.select().from(t.payments).where(eq(t.payments.providerPaymentId, p.providerPaymentId)).limit(1);
    if (seen && seen.status !== "failed" && seen.status !== "authorized") return "duplicate";
    const record = async (status: string) => {
      await tx.insert(t.payments).values({ orderId: order.id, provider, providerOrderId: p.providerOrderId, providerPaymentId: p.providerPaymentId, status, amountPaise: p.amountPaise, method: p.method ?? null })
        .onConflictDoUpdate({ target: t.payments.providerPaymentId, set: { status, amountPaise: p.amountPaise } });
    };
    const flag = async (status: string, action: string, detail: string) => {
      await record(status);
      await recordAudit(tx, { actorId: null, action, entity: `Order ${order.orderNo}`, detail });
    };
    if (p.amountPaise !== order.totalPaise) {
      await flag("amount_mismatch", "payment.amount_mismatch", `Payment ${p.providerPaymentId} of ${rupees(p.amountPaise)} for a ${rupees(order.totalPaise)} order. Not fulfilled.`);
      return "amount_mismatch";
    }
    if (order.status === "paid" || order.status === "partially_refunded" || order.status === "refunded") {
      if (order.paymentRef === p.providerPaymentId) return "duplicate";
      await flag("needs_refund", "payment.extra", `Second payment ${p.providerPaymentId} for an order already paid with ${order.paymentRef}. Refund it from the gateway.`);
      return "extra_payment";
    }
    const late = order.status !== "pending";
    await record("captured");
    const done = await fulfil(tx, order.id, { method: normaliseMethod(p.method), paymentRef: p.providerPaymentId }, now);
    // Paid, but nothing new was given (for example a replaced order and its replacement both paid): finance refunds it.
    if (done && done.granted === 0 && order.totalPaise > 0) await flag("needs_refund", "payment.nothing_new", `Payment ${p.providerPaymentId} for order ${order.orderNo} gave the learner nothing they did not already have. Refund it.`);
    else if (late) await recordAudit(tx, { actorId: null, action: "payment.late", entity: `Order ${order.orderNo}`, detail: `Paid after the order ${order.status}; fulfilled.` });
    return "fulfilled";
  });
}

const normaliseMethod = (m?: string) => (m === "upi" || m === "card" || m === "netbanking" || m === "wallet" ? m : m ? "card" : "upi");

/** A declined attempt: the order stays pending so the learner can retry (P2, P4). Ignored once the order is paid. */
export async function failPayment(db: Db, provider: PaymentProvider["name"], p: { providerOrderId: string; providerPaymentId: string; amountPaise: number; reason?: string }) {
  const link = await orderOfGatewayOrder(db, p.providerOrderId);
  if (!link) return;
  await db.insert(t.payments).values({ orderId: link.orderId, provider, providerOrderId: p.providerOrderId, providerPaymentId: p.providerPaymentId, status: "failed", amountPaise: p.amountPaise }).onConflictDoNothing();
  await db.update(t.orders).set({ failureReason: p.reason ? `${p.reason} No money was taken. You can try again.` : DECLINED, paymentRef: null }).where(and(eq(t.orders.id, link.orderId), eq(t.orders.status, "pending")));
}

async function applyGatewayPayment(db: Db, provider: PaymentProvider["name"], gp: ProviderPayment, now: Date) {
  if (gp.status === "captured") return capturePayment(db, provider, gp, now);
  if (gp.status === "failed") return void (await failPayment(db, provider, gp));
  if (gp.status === "authorized" || gp.status === "created") {
    // The bank has not confirmed yet: show "processing" and wait for the webhook or the next reconciliation.
    const link = await orderOfGatewayOrder(db, gp.providerOrderId);
    if (link) await db.update(t.orders).set({ paymentRef: gp.providerPaymentId, failureReason: null }).where(and(eq(t.orders.id, link.orderId), eq(t.orders.status, "pending")));
  }
}

/**
 * The browser's report after the payment window closes (the Razorpay handler). It proves nothing by itself: the signature
 * must match (a made-up payment id fails here, P14), and the payment is then confirmed with the gateway before access is given.
 */
export async function confirmFromBrowser(db: Db, provider: PaymentProvider, userId: string, orderId: string, input: { providerOrderId: string; providerPaymentId: string; signature: string }, now = new Date()): Promise<OrderDto> {
  const order = await orderFor(db, orderId, userId);
  const link = await orderOfGatewayOrder(db, input.providerOrderId);
  if (!link || link.orderId !== order.id) throw new AppError("bad_payment", "This payment does not belong to this order.", 422);
  if (!provider.verifyCheckout(input)) throw new AppError("bad_signature", "We could not confirm this payment. If money was taken, it will be matched or refunded automatically.", 400);
  const gp = await provider.fetchPayment(input.providerPaymentId);
  if (gp && gp.providerOrderId === input.providerOrderId) await applyGatewayPayment(db, provider.name, gp, now);
  return orderFor(db, orderId, userId);
}

/** Asks the gateway about an unpaid order and applies what it says (FR-PAY-07, missed webhooks P7). */
export async function reconcile(db: Db, provider: PaymentProvider, orderId: string, now = new Date()): Promise<void> {
  const [p] = await db.select({ providerOrderId: t.payments.providerOrderId }).from(t.payments).where(and(eq(t.payments.orderId, orderId), eq(t.payments.status, "created"), eq(t.payments.provider, provider.name))).limit(1);
  if (!p?.providerOrderId) return;
  const payments = await provider.fetchOrderPayments(p.providerOrderId);
  const captured = payments.find((x) => x.status === "captured");
  if (captured) return void (await capturePayment(db, provider.name, captured, now));
  const pending = payments.find((x) => x.status === "authorized");
  if (pending) return void (await applyGatewayPayment(db, provider.name, pending, now));
  const failed = payments.find((x) => x.status === "failed");
  if (failed) await failPayment(db, provider.name, failed);
}

/** "Check payment status" on the status page. */
export async function refreshOwnOrder(db: Db, provider: PaymentProvider, userId: string, orderId: string, now = new Date()): Promise<OrderDto> {
  const order = await orderFor(db, orderId, userId);
  if (order.status === "pending") await reconcile(db, provider, order.id, now);
  return orderFor(db, orderId, userId);
}

// ---- Webhooks ----

/**
 * Razorpay webhooks (FR-PAY-05). The signature is checked against the raw body before anything else (a forged one gets 400
 * and changes nothing, P8). The event id is stored in the same transaction as its effects, so a repeated delivery is
 * ignored (P6) and a failure rolls both back for the gateway to retry.
 */
export async function handleWebhook(db: Db, provider: PaymentProvider, rawBody: string, signature: string, eventId: string | null, now = new Date()): Promise<{ ok: true; duplicate?: boolean }> {
  if (!provider.verifyWebhook(rawBody, signature)) throw new AppError("bad_signature", "Invalid signature.", 400);
  let event: PaymentEvent;
  let payload: unknown;
  try {
    payload = JSON.parse(rawBody);
    event = provider.parseWebhook(rawBody, eventId);
  } catch {
    throw new AppError("invalid_json", "The request is not valid JSON.", 400);
  }
  return db.transaction(async (tx) => {
    const fresh = await tx.insert(t.webhookEvents).values({ id: `${provider.name}:${event.id}`, provider: provider.name, type: event.type === "ignored" ? event.name : event.type, payload }).onConflictDoNothing().returning({ id: t.webhookEvents.id });
    if (!fresh.length) return { ok: true as const, duplicate: true };
    if (event.type === "payment.captured") await capturePayment(tx, provider.name, event, now);
    else if (event.type === "payment.failed") await failPayment(tx, provider.name, event);
    else if (event.type === "refund.processed") await tx.update(t.refunds).set({ gatewayStatus: "processed" }).where(eq(t.refunds.providerRefundId, event.providerRefundId));
    await tx.update(t.webhookEvents).set({ processedAt: now }).where(eq(t.webhookEvents.id, fresh[0].id));
    return { ok: true as const };
  });
}

// ---- The scheduled sweep ----

/**
 * Every couple of minutes: ask the gateway about unpaid orders that have a gateway order (a missed webhook is caught here,
 * P7), then expire unpaid orders past their time (30 minutes at checkout, P5). Expiry sends no email and gives no access;
 * a held mentoring slot is released. Safe to run twice.
 */
export async function sweepPendingOrders(db: Db, provider: PaymentProvider, now = new Date()): Promise<{ reconciled: number; expired: number }> {
  const withGateway = await db.selectDistinct({ id: t.orders.id }).from(t.orders).innerJoin(t.payments, and(eq(t.payments.orderId, t.orders.id), eq(t.payments.status, "created"), eq(t.payments.provider, provider.name)))
    .where(and(eq(t.orders.status, "pending"), or(lte(t.orders.createdAt, new Date(now.getTime() - 2 * MIN)), lte(t.orders.expiresAt, now)))).limit(50);
  let reconciled = 0;
  for (const o of withGateway) {
    try {
      await reconcile(db, provider, o.id, now);
      reconciled++;
    } catch (e) {
      log("warn", "reconcile_failed", { orderId: o.id, ...errorFields(e) }); // the next sweep tries again
    }
  }
  const expired = await db.update(t.orders).set({ status: "expired" }).where(and(eq(t.orders.status, "pending"), isNotNull(t.orders.expiresAt), lte(t.orders.expiresAt, now))).returning({ id: t.orders.id });
  if (expired.length) {
    const held = await db.select({ refId: t.orderItems.refId }).from(t.orderItems).where(and(inArray(t.orderItems.orderId, expired.map((e) => e.id)), eq(t.orderItems.type, "mentoring")));
    if (held.length) await db.update(t.bookings).set({ status: "cancelled", cancelledAt: now }).where(and(inArray(t.bookings.id, held.map((h) => h.refId)), eq(t.bookings.status, "pending_payment")));
  }
  return { reconciled, expired: expired.length };
}

// ---- Finance ----

/** "Reconcile now" in the admin (FR-ADM-14): only the gateway's word can mark an order paid. */
/**
 * Finance refunded a flagged payment (paid twice, after its order was replaced, or with the wrong amount) by hand in the
 * gateway's dashboard. The payment leaves the "needs a refund" list; the note and who did it go in the audit log.
 */
export async function resolveFlaggedPayment(db: Db, actorId: string, paymentId: string, note: string) {
  const text = note.trim();
  if (text.length < 3) throw new AppError("note_required", "Say what was done, for example the Razorpay refund id.", 422);
  const [p] = await db.update(t.payments).set({ status: "refunded_manually" }).where(and(eq(t.payments.id, paymentId), inArray(t.payments.status, ["needs_refund", "amount_mismatch"]))).returning();
  if (!p) throw new AppError("not_found", "This payment is not waiting for a refund.", 404);
  await recordAudit(db, { actorId, action: "payment.refunded_manually", entity: `payment:${p.id}`, detail: `${p.providerPaymentId ?? ""} ${rupees(p.amountPaise)}: ${text}` });
}

export async function adminReconcile(db: Db, provider: PaymentProvider, actorId: string, orderId: string, now = new Date()): Promise<OrderDto> {
  const order = await orderFor(db, orderId);
  if (order.status === "paid") throw new AppError("already_paid", "This order is already paid.", 409);
  if (order.status !== "pending" && order.status !== "expired" && order.status !== "failed") throw new AppError("bad_state", "Only an unpaid order can be reconciled.", 409);
  await reconcile(db, provider, orderId, now);
  const after = await orderFor(db, orderId);
  await recordAudit(db, { actorId, action: "order.reconciled", entity: `Order ${order.orderNo}`, detail: after.status === "paid" ? "Payment confirmed with the gateway and the order fulfilled" : "The gateway has no completed payment" });
  if (after.status !== "paid") throw new AppError("not_paid", "The gateway has no completed payment for this order.", 409);
  return after;
}

/** A payment taken outside the site, such as a bank transfer (FR-PAY-12): a paid order with an invoice, and access at once. */
export async function recordOfflinePayment(db: Db, actorId: string, input: { email: string; items: { type: "course" | "bundle"; id: string }[]; amountPaise: number; reference: string }, now = new Date()): Promise<OrderDto> {
  const [user] = await db.select().from(t.users).where(sql`lower(${t.users.email}) = lower(${input.email.trim()})`).limit(1);
  if (!user) throw new AppError("no_user", "No learner has this email address.", 404);
  if (!input.items.length) throw new AppError("no_items", "Choose a course or bundle.", 422);
  if (!Number.isInteger(input.amountPaise) || input.amountPaise < 0) throw new AppError("amount", "Enter the amount received in rupees.", 422);
  const reference = input.reference.trim();
  if (reference.length < 3) throw new AppError("reference", "Enter the bank reference or receipt number.", 422);
  const q = quote(await pricingState(db, user.id, wantedFor(input.items), now), user.id, input.items, undefined, now);
  if (!q.lines.length) throw new AppError("owned", "The learner already has everything chosen.", 422);
  const last = (await loadOrders(db, eq(t.orders.userId, user.id))).at(-1)?.billing;
  const tax = (await siteSettings(db)).tax;
  // The amount received is spread over the lines in proportion to their prices, for the invoice.
  const sum = q.subtotalPaise || 1;
  let left = input.amountPaise;
  const items = q.lines.map((l, i): NewItem => {
    const share = i === q.lines.length - 1 ? left : Math.round((input.amountPaise * l.unitPaise) / sum);
    left -= share;
    return { type: l.type, id: l.id, title: l.title, unitPaise: l.unitPaise, discountPaise: Math.max(0, l.unitPaise - share), totalPaise: share, gstRateBp: l.gstRateBp ?? DEFAULT_GST_BP };
  });
  const id = await db.transaction(async (tx) => {
    const order = await insertOrder(tx, { userId: user.id, kind: "offline", items, billing: last ?? { name: user.fullName, email: user.email, stateCode: tax.stateCode, address: "Address not provided" }, expiresAt: null, now });
    await fulfil(tx, order.id, { method: "offline", paymentRef: reference }, now);
    await recordAudit(tx, { actorId, action: "order.offline_payment", entity: `Order ${order.orderNo}`, detail: `${rupees(input.amountPaise)} from ${user.email}, ref ${reference}` });
    return order.id;
  });
  return orderFor(db, id);
}

export async function resendInvoice(db: Db, actorId: string, orderId: string, now = new Date()) {
  const order = await orderFor(db, orderId);
  if (!order.invoiceNo) throw new AppError("no_invoice", "This order has no invoice.", 409);
  await mail(db, order.billing.email, "orders.invoice", { name: order.billing.name, orderNo: order.orderNo, invoiceNo: order.invoiceNo }, now);
  await recordAudit(db, { actorId, action: "order.invoice_resent", entity: `Order ${order.orderNo}`, detail: `To ${order.billing.email}` });
}
