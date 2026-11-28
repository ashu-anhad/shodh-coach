import { desc, eq, inArray, sql } from "drizzle-orm";

import type { RefundItemCheck } from "~/lib/pricing";
import type { SiteSettings, Subscription } from "~/lib/types";
import type { Db } from "../db/client";
import * as t from "../db/schema";
import { eligibilityFor } from "./refunds";
import { loadOrders, siteSettings, toRefund, toSubscription, type OrderDto, type RefundDto } from "./state";

export interface MyCommerce {
  orders: OrderDto[];
  refunds: RefundDto[];
  subscriptions: Subscription[];
  /** What the refund policy allows now, per paid order, as the server decides it. */
  refundChecks: Record<string, { items: RefundItemCheck[]; refundablePaise: number }>;
  settings: Pick<SiteSettings, "tax" | "refund">;
}

export async function myCommerce(db: Db, userId: string, now = new Date()): Promise<MyCommerce> {
  const orders = await loadOrders(db, eq(t.orders.userId, userId));
  const ids = orders.map((o) => o.id);
  const refundRows = ids.length ? await db.select().from(t.refunds).where(inArray(t.refunds.orderId, ids)).orderBy(desc(t.refunds.createdAt)) : [];
  const subs = await db.select().from(t.subscriptions).where(eq(t.subscriptions.userId, userId));
  const settings = await siteSettings(db);
  const refundChecks: MyCommerce["refundChecks"] = {};
  for (const o of orders.filter((x) => x.status === "paid" || x.status === "partially_refunded").slice(-20)) refundChecks[o.id] = await eligibilityFor(db, o, now);
  const orderNo = new Map(orders.map((o) => [o.id, o.orderNo]));
  return { orders, refunds: refundRows.map((r) => toRefund(r, orderNo.get(r.orderId) ?? "")), subscriptions: subs.map(toSubscription), refundChecks, settings: { tax: settings.tax, refund: settings.refund } };
}

export interface FlaggedPayment { id: string; orderId: string; orderNo: string; providerPaymentId: string; status: string; amountPaise: number; createdAt: string }

/** Finance view: recent orders, refunds, memberships and payments that need a manual refund. Paging arrives with the admin phase (B6). */
export async function adminCommerce(db: Db) {
  const recent = await db.select({ id: t.orders.id }).from(t.orders).orderBy(desc(t.orders.createdAt)).limit(300);
  const orders = recent.length ? await loadOrders(db, inArray(t.orders.id, recent.map((r) => r.id))) : [];
  const refundRows = await db.select({ r: t.refunds, orderNo: t.orders.orderNo }).from(t.refunds).innerJoin(t.orders, eq(t.orders.id, t.refunds.orderId)).orderBy(desc(t.refunds.createdAt)).limit(300);
  const subs = await db.select().from(t.subscriptions);
  const flagged = await db.select({ p: t.payments, orderNo: t.orders.orderNo }).from(t.payments).innerJoin(t.orders, eq(t.orders.id, t.payments.orderId)).where(inArray(t.payments.status, ["needs_refund", "amount_mismatch"])).orderBy(desc(t.payments.createdAt)).limit(100);
  const userIds = [...new Set([...orders.map((o) => o.userId), ...subs.map((s) => s.userId), ...refundRows.map((r) => r.r.userId)])];
  const users = userIds.length ? await db.select({ id: t.users.id, fullName: t.users.fullName, email: t.users.email }).from(t.users).where(inArray(t.users.id, userIds)) : [];
  const [pending] = await db.select({ n: sql<number>`count(*)::int` }).from(t.refunds).where(eq(t.refunds.status, "requested"));
  return {
    orders, refunds: refundRows.map((x) => toRefund(x.r, x.orderNo)), subscriptions: subs.map(toSubscription), users, pendingRefunds: pending.n,
    flaggedPayments: flagged.map(({ p, orderNo }): FlaggedPayment => ({ id: p.id, orderId: p.orderId, orderNo, providerPaymentId: p.providerPaymentId ?? "", status: p.status, amountPaise: p.amountPaise, createdAt: p.createdAt.toISOString() })),
  };
}
