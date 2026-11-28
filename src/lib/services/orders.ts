import { adoptMine, api } from "../api/client";
import { API_MODE } from "../api/mode";
import { GSTIN_PATTERN, type CheckoutItem, financialYear, quote } from "../pricing";
import { isEnrolmentLive } from "../selectors";
import { STATES } from "~/data/taxonomy";
import { mutate, store } from "../store";
import type { AppState, Billing, Order, OrderItem, User } from "../types";
import { AppError, delay, nowIso, uid } from "./base";
import { activateSubscription } from "./membership";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const pad = (n: number) => String(n).padStart(6, "0");

function me(): User {
  const s = store.getState();
  const user = s.users.find((u) => u.id === s.sessionUserId);
  if (!user) throw new AppError("unauthenticated", "Log in to continue.", 401);
  return user;
}

export interface BillingInput extends Billing {
  acceptTerms: boolean;
}

export function validateBilling(b: BillingInput): string | null {
  if (b.name.trim().length < 2) return "Enter the billing name.";
  if (!EMAIL.test(b.email.trim())) return "Enter a valid email address.";
  if (!STATES.some((s) => s.code === b.stateCode)) return "Choose your state. It decides how GST is shown on the invoice.";
  if (b.address.trim().length < 5) return "Enter your billing address.";
  if (b.gstin && !GSTIN_PATTERN.test(b.gstin.trim().toUpperCase())) return "That GSTIN doesn't look right. It has 15 characters, for example 27AAAAA0000A1Z5.";
  if (!b.acceptTerms) return "Accept the Terms and the Refund policy to continue.";
  return null;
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
export async function refreshOrder(orderId: string): Promise<Order> {
  await delay(500);
  const user = me();
  const order = store.getState().orders.find((o) => o.id === orderId && o.userId === user.id);
  if (!order) throw new AppError("not_found", "Order not found.", 404);
  if (order.status === "pending" && order.paymentRef && !order.failureReason) mutate((d) => markPaid(d, d.orders.find((x) => x.id === orderId)!, user, order.method ?? "upi"));
  return store.getState().orders.find((o) => o.id === orderId)!;
}

/** Free course: instant enrolment with no billing form and no invoice (FR-PAY-01, free courses). */
/** Enrols in a free course. In API mode there is no order for it yet (orders arrive with commerce, B4), so it returns null. */
export async function enrolFree(courseId: string): Promise<Order | null> {
  if (API_MODE) return void adoptMine(await api("POST", "/api/learn/enrol", { courseId })), null;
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
