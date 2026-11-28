import { refundEligibility } from "../pricing";
import { mutate, store } from "../store";
import type { AppState, Order, Refund, User } from "../types";
import { AppError, delay, nowIso, uid } from "./base";
import { financialYear } from "../pricing";

function me(): User {
  const s = store.getState();
  const user = s.users.find((u) => u.id === s.sessionUserId);
  if (!user) throw new AppError("unauthenticated", "Log in to continue.", 401);
  return user;
}

export async function requestRefund(orderId: string, reason: string, itemKeys?: string[]): Promise<Refund> {
  await delay(300);
  const user = me();
  const state = store.getState();
  const order = state.orders.find((o) => o.id === orderId && o.userId === user.id);
  if (!order) throw new AppError("not_found", "Order not found.", 404);
  if (reason.trim().length < 10) throw new AppError("reason_required", "Tell us why you want a refund (at least 10 characters).", 422);
  const check = refundEligibility(state, order, new Date());
  const chosen = check.items.filter((i) => i.eligible && (!itemKeys || itemKeys.includes(i.key)));
  if (chosen.length === 0) throw new AppError("not_eligible", "This order isn't eligible for a refund under the refund policy.", 422);
  const refund: Refund = {
    id: uid("rf"), orderId: order.id, orderNo: order.orderNo, userId: user.id, itemIds: chosen.map((c) => c.key), amountPaise: chosen.reduce((s, c) => s + c.amountPaise, 0),
    reason: reason.trim(), status: "requested", createdAt: nowIso(),
  };
  mutate((d) => {
    d.refunds.unshift(refund);
    d.mailbox.unshift({ id: uid("m"), to: user.email, createdAt: nowIso(), subject: `Refund requested for order ${order.orderNo}`, body: "We will review it within 3 working days.", link: `/orders/${order.orderNo}` });
  });
  return refund;
}

function revokeAccess(d: AppState, order: Order, key: string) {
  const [type, id] = key.split(":");
  if (type === "course") {
    for (const e of d.enrolments) if (e.orderId === order.id && e.courseId === id) e.status = "revoked";
  } else if (type === "bundle") {
    const ids = d.bundles.find((b) => b.id === id)?.courseIds ?? [];
    for (const e of d.enrolments) if (e.orderId === order.id && ids.includes(e.courseId)) e.status = "revoked";
  } else if (type === "session") {
    const reg = d.registrations.find((r) => r.sessionId === id && r.userId === order.userId && r.status === "registered");
    if (reg) {
      reg.status = "cancelled";
      const s = d.sessions.find((x) => x.id === id);
      if (s) s.registered = Math.max(0, s.registered - 1);
    }
  } else if (type === "membership") {
    const sub = d.subscriptions.find((s) => s.userId === order.userId);
    if (sub) sub.status = "expired";
    for (const e of d.enrolments) if (e.userId === order.userId && e.source === "membership") e.status = "revoked";
  }
}

/** Finance decision (FR-REF-03, 04, 06). Approving revokes access and issues a credit note. The admin screen arrives in round 7. */
export async function decideRefund(refundId: string, approve: boolean, note?: string): Promise<void> {
  await delay(300);
  const refund = store.getState().refunds.find((r) => r.id === refundId);
  if (!refund || refund.status !== "requested") throw new AppError("not_pending", "This refund was already decided.", 409);
  mutate((d) => {
    const r = d.refunds.find((x) => x.id === refundId)!;
    const order = d.orders.find((o) => o.id === r.orderId)!;
    r.status = approve ? "approved" : "rejected";
    r.decidedAt = nowIso();
    r.note = note;
    const user = d.users.find((u) => u.id === r.userId);
    if (approve) {
      d.counters.invoice += 1;
      r.creditNoteNo = `OA/CN/${financialYear(r.decidedAt)}/${String(d.counters.invoice).padStart(6, "0")}`;
      order.refundedPaise = (order.refundedPaise ?? 0) + r.amountPaise;
      order.status = order.refundedPaise >= order.totalPaise ? "refunded" : "partially_refunded";
      r.itemIds.forEach((k) => revokeAccess(d, order, k));
    }
    if (user) {
      d.notifications.unshift({ id: uid("n"), userId: user.id, category: "orders", title: approve ? "Refund approved" : "Refund not approved", body: approve ? `₹${(r.amountPaise / 100).toLocaleString("en-IN")} will reach your account in 5 to 7 working days.` : (note ?? "See the refund policy."), href: `/orders/${order.orderNo}`, createdAt: nowIso(), read: false });
      d.mailbox.unshift({ id: uid("m"), to: user.email, createdAt: nowIso(), subject: approve ? `Refund approved: ${order.orderNo}` : `Refund update: ${order.orderNo}`, body: approve ? `Credit note ${r.creditNoteNo} is in your order history.` : (note ?? "Your request was not approved."), link: `/orders/${order.orderNo}` });
    }
  });
}
