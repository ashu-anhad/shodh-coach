import { and, eq } from "drizzle-orm";

import { AppError } from "~/lib/errors";
import { refundEligibility, type RefundItemCheck } from "~/lib/pricing";
import { recordAudit } from "../audit";
import type { Db } from "../db/client";
import * as t from "../db/schema";
import { enqueue } from "../jobs/runner";
import type { PaymentProvider } from "../providers/types";
import { revokeItem } from "./fulfil";
import { creditNoteNo, mail, nextNumber, notify, rupees } from "./ledger";
import { orderFor } from "./orders";
import { pricingState, toRefund, type OrderDto, type RefundDto } from "./state";

/** What the refund policy allows for each item of an order, worked out on the server (FR-REF-02). */
export async function eligibilityFor(db: Db, order: OrderDto, now: Date): Promise<{ items: RefundItemCheck[]; refundablePaise: number }> {
  const ids = (type: string) => order.items.filter((i) => i.type === type).map((i) => i.id);
  const state = await pricingState(db, order.userId, { courseIds: ids("course"), bundleIds: ids("bundle"), sessionIds: ids("session"), bookingIds: ids("mentoring"), orderIds: [order.id] }, now);
  return refundEligibility(state, order, now);
}

export async function requestRefund(db: Db, userId: string, orderId: string, input: { reason: string; itemKeys?: string[] }, now = new Date()): Promise<RefundDto> {
  const order = await orderFor(db, orderId, userId);
  const reason = input.reason.trim();
  if (reason.length < 10) throw new AppError("reason_required", "Tell us why you want a refund (at least 10 characters).", 422);
  const [user] = await db.select({ email: t.users.email, fullName: t.users.fullName }).from(t.users).where(eq(t.users.id, userId)).limit(1);
  const saved = await db.transaction(async (tx) => {
    // The order row lock makes two requests at once (a double click, two tabs) take turns; the second sees the first.
    await tx.select({ id: t.orders.id }).from(t.orders).where(eq(t.orders.id, orderId)).for("update");
    const check = await eligibilityFor(tx, await orderFor(tx, orderId, userId), now);
    const chosen = check.items.filter((i) => i.eligible && (!input.itemKeys || input.itemKeys.includes(i.key)));
    if (!chosen.length) throw new AppError("not_eligible", "This order isn't eligible for a refund under the refund policy.", 422);
    const [r] = await tx.insert(t.refunds).values({ orderId, userId, itemIds: chosen.map((c) => c.key), amountPaise: chosen.reduce((s, c) => s + c.amountPaise, 0), reason, status: "requested", createdAt: now }).returning();
    await mail(tx, user.email, "orders.refund_requested", { name: user.fullName, orderNo: order.orderNo }, now);
    return r;
  });
  return toRefund(saved, order.orderNo);
}

/**
 * Approves a refund inside a transaction: credit note number (gapless), order totals, access taken back. The money goes back
 * through the gateway in a job, so a gateway hiccup is retried and never undoes the decision. Offline and free orders are
 * paid back by hand (the job marks them "manual").
 */
async function approveInTx(tx: Db, refundId: string, deciderId: string | null, now: Date) {
  const [r] = await tx.select().from(t.refunds).where(eq(t.refunds.id, refundId)).for("update").limit(1);
  if (!r || r.status !== "requested") throw new AppError("not_pending", "This refund was already decided.", 409);
  const [order] = await tx.select().from(t.orders).where(eq(t.orders.id, r.orderId)).for("update").limit(1);
  const done = (await tx.select({ itemIds: t.refunds.itemIds }).from(t.refunds).where(and(eq(t.refunds.orderId, order.id), eq(t.refunds.status, "approved")))).flatMap((x) => x.itemIds);
  if (r.itemIds.some((k) => done.includes(k)) || order.refundedPaise + r.amountPaise > order.totalPaise) throw new AppError("already_refunded", "Part of this refund was already paid back.", 409);
  const cn = creditNoteNo(await nextNumber(tx, "credit_note"), now);
  const [saved] = await tx.update(t.refunds).set({ status: "approved", decidedAt: now, deciderId, creditNoteNo: cn, gatewayStatus: "queued" }).where(eq(t.refunds.id, refundId)).returning();
  const refunded = order.refundedPaise + r.amountPaise;
  await tx.update(t.orders).set({ refundedPaise: refunded, status: refunded >= order.totalPaise ? "refunded" : "partially_refunded" }).where(eq(t.orders.id, order.id));
  for (const key of r.itemIds) await revokeItem(tx, order, key, now);
  await enqueue(tx, "payments.refund", { refundId }, now);
  const [user] = await tx.select({ email: t.users.email, fullName: t.users.fullName }).from(t.users).where(eq(t.users.id, r.userId)).limit(1);
  await notify(tx, r.userId, "Refund approved", `${rupees(r.amountPaise)} will reach your account in 5 to 7 working days.`, `/orders/${order.orderNo}`);
  await mail(tx, user.email, "orders.refund_approved", { name: user.fullName, orderNo: order.orderNo, creditNoteNo: cn }, now);
  return { saved, orderNo: order.orderNo };
}

/** Finance decision (FR-REF-03, 04, 06). */
export async function decideRefund(db: Db, actorId: string, refundId: string, approve: boolean, note: string | undefined, now = new Date()): Promise<RefundDto> {
  const text = note?.trim();
  if (!approve && (text?.length ?? 0) < 5) throw new AppError("note", "Tell the learner why it was not approved (5 characters or more).", 422);
  return db.transaction(async (tx) => {
    if (approve) {
      const { saved, orderNo } = await approveInTx(tx, refundId, actorId, now);
      await recordAudit(tx, { actorId, action: "refund.approved", entity: `Refund ${refundId}`, detail: `${rupees(saved.amountPaise)} on ${orderNo}, credit note ${saved.creditNoteNo}${text ? `. ${text}` : ""}` });
      return toRefund(saved, orderNo);
    }
    const [saved] = await tx.update(t.refunds).set({ status: "rejected", decidedAt: now, deciderId: actorId, note: text }).where(and(eq(t.refunds.id, refundId), eq(t.refunds.status, "requested"))).returning();
    if (!saved) throw new AppError("not_pending", "This refund was already decided.", 409);
    const [order] = await tx.select({ orderNo: t.orders.orderNo }).from(t.orders).where(eq(t.orders.id, saved.orderId)).limit(1);
    const [user] = await tx.select({ email: t.users.email, fullName: t.users.fullName }).from(t.users).where(eq(t.users.id, saved.userId)).limit(1);
    await notify(tx, saved.userId, "Refund not approved", text!, `/orders/${order.orderNo}`);
    await mail(tx, user.email, "orders.refund_rejected", { name: user.fullName, orderNo: order.orderNo, note: text! }, now);
    await recordAudit(tx, { actorId, action: "refund.rejected", entity: `Refund ${refundId}`, detail: text! });
    return toRefund(saved, order.orderNo);
  });
}

/** A refund the policy grants without review, such as cancelling a booking or a ticket in time (used by live sessions and mentoring). */
export async function autoRefund(tx: Db, orderId: string, itemKey: string, reason: string, now: Date) {
  const [order] = await tx.select().from(t.orders).where(eq(t.orders.id, orderId)).limit(1);
  if (!order || (order.status !== "paid" && order.status !== "partially_refunded")) return null;
  const line = (await tx.select().from(t.orderItems).where(eq(t.orderItems.orderId, orderId))).find((i) => `${i.type}:${i.refId}` === itemKey);
  if (!line || line.totalPaise <= 0) return null;
  const [r] = await tx.insert(t.refunds).values({ orderId, userId: order.userId, itemIds: [itemKey], amountPaise: line.totalPaise, reason, status: "requested", createdAt: now }).returning();
  return (await approveInTx(tx, r.id, null, now)).saved;
}

/**
 * Job: send an approved refund to the gateway. A refund that already has a gateway id is left alone. Before each call the
 * refund is marked "sending"; if a reply was lost (a timeout, a crash), the retry first looks for a gateway refund with this
 * credit note number as its receipt, so the money is never sent twice.
 */
export async function pushRefundToGateway(db: Db, provider: PaymentProvider, refundId: string) {
  const [r] = await db.select().from(t.refunds).where(eq(t.refunds.id, refundId)).limit(1);
  if (!r || r.status !== "approved" || r.providerRefundId) return;
  const [order] = await db.select().from(t.orders).where(eq(t.orders.id, r.orderId)).limit(1);
  const [captured] = order.paymentRef ? await db.select().from(t.payments).where(and(eq(t.payments.providerPaymentId, order.paymentRef), eq(t.payments.provider, provider.name))).limit(1) : [];
  if (!captured) {
    await db.update(t.refunds).set({ gatewayStatus: "manual" }).where(eq(t.refunds.id, refundId)); // offline, free or another gateway: finance pays it back by hand
    return;
  }
  const receipt = r.creditNoteNo ?? r.id;
  if (r.gatewayStatus === "sending") {
    const sent = (await provider.fetchRefunds(captured.providerPaymentId!)).find((x) => x.receipt === receipt);
    if (sent) return void (await db.update(t.refunds).set({ providerRefundId: sent.providerRefundId, gatewayStatus: sent.status }).where(eq(t.refunds.id, refundId)));
  }
  await db.update(t.refunds).set({ gatewayStatus: "sending" }).where(eq(t.refunds.id, refundId));
  const { providerRefundId, status } = await provider.refund({ providerPaymentId: captured.providerPaymentId!, amountPaise: r.amountPaise, receipt });
  await db.update(t.refunds).set({ providerRefundId, gatewayStatus: status }).where(eq(t.refunds.id, refundId));
}
