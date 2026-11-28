import { api, loadMine } from "../api/client";
import { API_MODE } from "../api/mode";
import { type BillingInput, type CheckoutItem, financialYear, quote, validateBilling } from "../pricing";
import { isEnrolmentLive } from "../selectors";
import { mutate, store } from "../store";
import type { AppState, Order, OrderItem, User } from "../types";
import { AppError, delay, nowIso, uid } from "./base";
import { activateSubscription } from "./membership";

export const pad = (n: number) => String(n).padStart(6, "0");
export { validateBilling, type BillingInput } from "../pricing";

/** API mode: what is bought leaves the cart, as the demo's fulfilment does. */
function dropBought(order: Order) {
  if (order.status !== "paid") return;
  mutate((d) => {
    const key = d.sessionUserId ?? "anon";
    d.carts[key] = (d.carts[key] ?? []).filter((c) => !order.items.some((i) => i.type === c.type && i.id === c.id));
  });
}

/** API mode: after a change to an order, reload my orders and access, then return the fresh order. */
async function settled(order: Order): Promise<Order> {
  await loadMine().catch(() => undefined);
  dropBought(order);
  return order;
}

function me(): User {
  const s = store.getState();
  const user = s.users.find((u) => u.id === s.sessionUserId);
  if (!user) throw new AppError("unauthenticated", "Log in to continue.", 401);
  return user;
}

export function nextOrderNo(d: AppState, at: string) {
  d.counters.order += 1;
  return `SC-${at.slice(2, 4)}-${pad(d.counters.order)}`;
}

function toItems(lines: ReturnType<typeof quote>["lines"]): OrderItem[] {
  return lines.map((l) => ({ type: l.type, id: l.id, title: l.title, billing: l.billing, unitPaise: l.unitPaise, discountPaise: l.discountPaise, totalPaise: l.totalPaise }));
}

/** Records a paid order with an invoice, inside a state change. Used for renewals and offline payments. */
export function recordPaidOrder(d: AppState, user: User, items: OrderItem[], method: Order["method"]): Order {
  const at = nowIso();
  d.counters.invoice += 1;
  const total = items.reduce((s, i) => s + i.totalPaise, 0);
  const order: Order = {
    id: uid("o"), orderNo: nextOrderNo(d, at), userId: user.id, items, subtotalPaise: items.reduce((s, i) => s + i.unitPaise, 0), discountPaise: items.reduce((s, i) => s + i.discountPaise, 0), totalPaise: total,
    status: "paid", method, paymentRef: `pay_demo_${Math.random().toString(36).slice(2, 10)}`, invoiceNo: `SC/${financialYear(at)}/${pad(d.counters.invoice)}`,
    billing: d.orders.filter((o) => o.userId === user.id).at(-1)?.billing ?? { name: user.fullName, email: user.email, stateCode: "27", address: user.profile?.institution ?? "India" }, createdAt: at, paidAt: at,
  };
  d.orders.push(order);
  return order;
}

/** Instant access once an order is paid (FR-PAY-06): enrolments, session tickets and memberships. Safe to call twice. */
function fulfil(d: AppState, order: Order, user: User) {
  const now = new Date();
  const enrol = (courseId: string, source: "purchase" | "bundle" | "free") => {
    if (d.enrolments.some((e) => e.userId === user.id && e.courseId === courseId && e.source !== "membership" && isEnrolmentLive(e, now))) return; // already owned: not duplicated (FR-BUN-07)
    const course = d.courses.find((c) => c.id === courseId);
    if (!course) return;
    // A membership enrolment for the same course is replaced by this permanent one.
    d.enrolments = d.enrolments.filter((e) => !(e.userId === user.id && e.courseId === courseId && e.source === "membership"));
    d.enrolments.push({ id: uid("e"), userId: user.id, courseId, source, orderId: order.id, startsAt: nowIso(), expiresAt: course.accessDays ? new Date(now.getTime() + course.accessDays * 86400e3).toISOString() : null, status: "active" });
  };
  for (const item of order.items) {
    if (item.type === "course") enrol(item.id, order.totalPaise === 0 ? "free" : "purchase");
    else if (item.type === "bundle") d.bundles.find((b) => b.id === item.id)?.courseIds.forEach((id) => enrol(id, "bundle"));
    else if (item.type === "session") {
      const s = d.sessions.find((x) => x.id === item.id);
      if (s && !d.registrations.some((r) => r.sessionId === s.id && r.userId === user.id && r.status !== "cancelled")) {
        d.registrations.push({ id: uid("rg"), sessionId: s.id, userId: user.id, name: user.fullName, email: user.email, status: "registered", createdAt: nowIso() });
        s.registered += 1;
      }
    } else if (item.type === "mentoring") {
      const b = d.bookings.find((x) => x.id === item.id);
      if (b && b.status === "pending_payment") {
        b.status = "booked";
        b.orderId = order.id;
        d.mailbox.unshift({ id: uid("m"), to: user.email, createdAt: nowIso(), subject: "Your mentoring session is booked", body: `Starts ${new Date(b.startsAt).toUTCString()}. The meeting link is on your Mentoring page.`, link: "/mentoring" });
      }
    } else activateSubscription(d, user.id, item.id, item.billing ?? "monthly", order.id);
  }
  // Bought items leave the cart.
  d.carts[user.id] = (d.carts[user.id] ?? []).filter((c) => !order.items.some((i) => i.type === c.type && i.id === c.id));
}

export function markPaid(d: AppState, order: Order, user: User, method: Order["method"]) {
  order.status = "paid";
  order.paidAt = nowIso();
  order.failureReason = undefined;
  order.method = method;
  order.paymentRef = order.paymentRef ?? `pay_demo_${Math.random().toString(36).slice(2, 10)}`;
  if (order.totalPaise > 0) {
    d.counters.invoice += 1;
    order.invoiceNo = `SC/${financialYear(order.paidAt)}/${pad(d.counters.invoice)}`;
  }
  if (order.couponCode) {
    const c = d.coupons.find((x) => x.code === order.couponCode);
    if (c) c.used += 1;
  }
  fulfil(d, order, user);
  d.notifications.unshift({ id: uid("n"), userId: user.id, category: "orders", title: order.totalPaise ? "Order confirmed" : "You're enrolled", body: order.totalPaise ? `We received your payment for order ${order.orderNo}.` : `Order ${order.orderNo} is complete.`, href: `/orders/${order.orderNo}`, createdAt: nowIso(), read: false });
  d.mailbox.unshift({ id: uid("m"), to: order.billing.email, createdAt: nowIso(), subject: `Order ${order.orderNo} confirmed`, body: `Thank you. Your access is ready.${order.invoiceNo ? ` Invoice ${order.invoiceNo} is in your order history.` : ""}`, link: `/orders/${order.orderNo}` });
}

/** Creates the order. A free total completes at once; otherwise it waits for payment (FR-PAY-02). */
export async function createOrder(input: { items: CheckoutItem[]; couponCode?: string; billing: BillingInput }): Promise<Order> {
  if (API_MODE) return settled((await api<{ order: Order }>("POST", "/api/checkout/orders", input)).order);
  await delay();
  const user = me();
  if (!user.emailVerified) throw new AppError("email_unverified", "Verify your email before buying. Check your inbox or use Resend in the banner.", 403);
  const problem = validateBilling(input.billing);
  if (problem) throw new AppError("invalid_billing", problem, 422);
  const state = store.getState();
  const q = quote(state, user.id, input.items, input.couponCode, new Date());
  if (q.couponError) throw new AppError(q.couponError.code, q.couponError.message, 422); // e.g. someone else used the last coupon (checked here, not after paying)
  if (q.lines.length === 0) throw new AppError("empty_cart", "There is nothing to buy. Everything in your cart is already yours.", 422);
  const membership = q.lines.find((l) => l.type === "membership");
  if (membership && state.subscriptions.some((s) => s.userId === user.id && s.status === "active" && !s.cancelAtPeriodEnd && s.planId === membership.id)) throw new AppError("already_member", "You already have this membership.", 409);

  const { acceptTerms: _terms, ...billing } = input.billing;
  void _terms;
  const at = nowIso();
  let id = "";
  mutate((d) => {
    const order: Order = {
      id: uid("o"), orderNo: nextOrderNo(d, at), userId: user.id, items: toItems(q.lines), subtotalPaise: q.subtotalPaise, discountPaise: q.discountPaise, totalPaise: q.totalPaise,
      couponCode: q.coupon?.code, status: "pending", billing: { ...billing, gstin: billing.gstin?.trim().toUpperCase() || undefined }, createdAt: at,
    };
    id = order.id;
    d.orders.push(order);
    if (order.totalPaise === 0) markPaid(d, order, user, "free");
  });
  return store.getState().orders.find((o) => o.id === id)!;
}

export type GatewayOutcome = "success" | "failure" | "pending";

/** Stand-in for Razorpay. "failure" leaves the order pending so the learner can retry; "pending" waits for the status check. */
export async function payOrder(orderId: string, outcome: GatewayOutcome, method: NonNullable<Order["method"]> = "upi"): Promise<Order> {
  if (API_MODE) {
    // The development payment window (mock gateway). A success is confirmed through the same route the real checkout uses.
    const r = await api<{ order: Order; confirm?: { providerOrderId: string; providerPaymentId: string; signature: string } }>("POST", `/api/dev/payments/${orderId}`, { outcome, method: method === "offline" || method === "free" ? "upi" : method });
    return settled(r.confirm ? await confirmPayment(orderId, r.confirm) : r.order);
  }
  await delay(600);
  const user = me();
  const order = store.getState().orders.find((o) => o.id === orderId && o.userId === user.id);
  if (!order) throw new AppError("not_found", "Order not found.", 404);
  if (order.status === "paid") return order; // a second payment or a repeated webhook changes nothing
  if (order.status !== "pending") throw new AppError("not_payable", "This order can't be paid any more.", 409);
  mutate((d) => {
    const o = d.orders.find((x) => x.id === orderId)!;
    o.method = method;
    if (outcome === "success") markPaid(d, o, user, method);
    else if (outcome === "failure") o.failureReason = "Your bank declined the payment. No money was taken. You can try again.";
    else {
      o.paymentRef = `pay_demo_${Math.random().toString(36).slice(2, 10)}`;
      o.failureReason = undefined;
    }
  });
  return store.getState().orders.find((o) => o.id === orderId)!;
}

/** "Check status": the prototype's version of the gateway webhook arriving late (FR-PAY-07). */
/** API mode: the payment window's report, checked by the server (signature, then the gateway) before anything is given. */
export async function confirmPayment(orderId: string, confirm: { providerOrderId: string; providerPaymentId: string; signature: string }): Promise<Order> {
  return (await api<{ order: Order }>("POST", `/api/orders/${orderId}/verify`, confirm)).order;
}

export interface CheckoutParams { provider: "mock" | "razorpay"; keyId: string; providerOrderId: string; amountPaise: number; orderNo: string; name: string; email: string; description: string }

/** API mode: opens (or reuses) the gateway order for one of my orders, for the payment window. */
export async function startPayment(orderId: string): Promise<CheckoutParams> {
  return (await api<{ checkout: CheckoutParams }>("POST", `/api/orders/${orderId}/pay`)).checkout;
}

/** API mode: reload my data after the Razorpay window confirmed a payment. */
export const afterPayment = (order: Order) => settled(order);

export async function refreshOrder(orderId: string): Promise<Order> {
  if (API_MODE) return settled((await api<{ order: Order }>("POST", `/api/orders/${orderId}/refresh`)).order);
  await delay(500);
  const user = me();
  const order = store.getState().orders.find((o) => o.id === orderId && o.userId === user.id);
  if (!order) throw new AppError("not_found", "Order not found.", 404);
  if (order.status === "pending" && order.paymentRef && !order.failureReason) mutate((d) => markPaid(d, d.orders.find((x) => x.id === orderId)!, user, order.method ?? "upi"));
  return store.getState().orders.find((o) => o.id === orderId)!;
}

/** Free course: instant enrolment with no billing form and no invoice (FR-PAY-01). In API mode the zero order arrives with the reload, so it returns null. */
export async function enrolFree(courseId: string): Promise<Order | null> {
  if (API_MODE) return void (await api("POST", "/api/learn/enrol", { courseId }), await loadMine()), null;
  await delay();
  const user = me();
  const state = store.getState();
  const course = state.courses.find((c) => c.id === courseId && c.status === "published");
  if (!course) throw new AppError("not_found", "Course not found.", 404);
  if (course.pricePaise > 0) throw new AppError("not_free", "This course is not free.", 422);
  const existing = state.orders.find((o) => o.userId === user.id && o.status === "paid" && o.items.some((i) => i.type === "course" && i.id === courseId));
  if (existing && state.enrolments.some((e) => e.userId === user.id && e.courseId === courseId && isEnrolmentLive(e))) return existing;
  let id = "";
  mutate((d) => {
    const at = nowIso();
    const order: Order = {
      id: uid("o"), orderNo: nextOrderNo(d, at), userId: user.id, items: [{ type: "course", id: course.id, title: course.title, unitPaise: 0, discountPaise: 0, totalPaise: 0 }],
      subtotalPaise: 0, discountPaise: 0, totalPaise: 0, status: "pending", billing: { name: user.fullName, email: user.email, stateCode: "27", address: user.profile?.institution ?? "India" }, createdAt: at,
    };
    id = order.id;
    d.orders.push(order);
    markPaid(d, order, user, "free");
  });
  return store.getState().orders.find((o) => o.id === id)!;
}
