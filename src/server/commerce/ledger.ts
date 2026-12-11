import { sql } from "drizzle-orm";

import { financialYear, gstRegistered } from "~/lib/pricing";
import type { TemplateKey } from "~/lib/templates";
import type { Billing, OrderItem } from "~/lib/types";
import type { Db } from "../db/client";
import { rowsOf } from "../db/rows";
import * as t from "../db/schema";
import { enqueue } from "../jobs/runner";
import { siteSettings } from "./state";

export const PENDING_MINUTES = 30;
/** The reason on an unpaid mentoring order whose booking the learner cancelled: a late payment for it must not book the slot again. */
export const CANCELLED_BY_LEARNER = "The learner cancelled the booking.";
export const pad6 = (n: number) => String(n).padStart(6, "0");

/**
 * The next number of a series (order, invoice, credit_note). The counter row stays locked until the transaction ends, so
 * numbers are gapless: a transaction that rolls back gives its number back, and two at once can never get the same one.
 */
export async function nextNumber(tx: Db, name: "order" | "invoice" | "credit_note" | "ticket"): Promise<number> {
  const rows = rowsOf<{ value: number }>(await tx.execute(sql`update counters set value = value + 1 where name = ${name} returning value`));
  if (!rows.length) throw new Error(`counter ${name} is missing`);
  return rows[0].value;
}

export const orderNo = (n: number, at: Date) => `SC-${at.toISOString().slice(2, 4)}-${pad6(n)}`;
export const invoiceNo = (n: number, at: Date) => `SC/${financialYear(at.toISOString())}/${pad6(n)}`;
export const creditNoteNo = (n: number, at: Date) => `SC/CN/${financialYear(at.toISOString())}/${pad6(n)}`;

export type NewItem = Pick<OrderItem, "type" | "id" | "title" | "billing" | "unitPaise" | "discountPaise" | "totalPaise"> & { gstRateBp: number };

/** Writes a pending order and its lines. Callers fulfil it (free, offline) or wait for the gateway. */
export async function insertOrder(tx: Db, o: { userId: string; kind: "checkout" | "renewal" | "offline" | "free"; items: NewItem[]; billing: Billing; couponCode?: string; expiresAt: Date | null; now: Date }) {
  // Whatever the caller priced, a seller without a GSTIN charges no GST (every order kind passes through here).
  const registered = gstRegistered((await siteSettings(tx)).tax);
  const items = registered ? o.items : o.items.map((i) => ({ ...i, gstRateBp: 0 }));
  const subtotal = items.reduce((s, i) => s + i.unitPaise, 0);
  const total = items.reduce((s, i) => s + i.totalPaise, 0);
  const [order] = await tx.insert(t.orders).values({
    orderNo: orderNo(await nextNumber(tx, "order"), o.now), userId: o.userId, kind: o.kind, subtotalPaise: subtotal, discountPaise: subtotal - total, totalPaise: total, couponCode: o.couponCode ?? null,
    status: "pending", billing: { ...o.billing, gstin: o.billing.gstin?.trim().toUpperCase() || undefined }, expiresAt: o.expiresAt, createdAt: o.now,
  }).returning();
  await tx.insert(t.orderItems).values(items.map((i) => ({ orderId: order.id, type: i.type, refId: i.id, title: i.title, billing: i.billing ?? null, unitPaise: i.unitPaise, discountPaise: i.discountPaise, totalPaise: i.totalPaise, gstRateBp: i.gstRateBp })));
  return order;
}

export async function notify(tx: Db, userId: string, title: string, body: string, href: string) {
  await tx.insert(t.notifications).values({ userId, category: "orders", title, body, href });
}

/** Emails go through the job table, so a provider outage never blocks a payment (they are retried with back-off). */
export async function mail(tx: Db, to: string, template: TemplateKey, vars: Record<string, string | undefined>, now: Date) {
  await enqueue(tx, "email.send", { to, template, vars }, now);
}

export const rupees = (paise: number) => `₹${(paise / 100).toLocaleString("en-IN", { minimumFractionDigits: paise % 100 ? 2 : 0 })}`;
