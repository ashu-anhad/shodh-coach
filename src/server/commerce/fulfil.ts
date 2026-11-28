import { and, eq, gt, inArray, isNull, lt, lte, ne, or, sql } from "drizzle-orm";

import { GRACE_DAYS } from "~/lib/selectors";
import { HOLD_MINUTES } from "~/lib/support";
import { recordAudit } from "../audit";
import type { Subscription } from "~/lib/types";
import { invalidatePublic } from "../catalogue/cache";
import type { Db } from "../db/client";
import * as t from "../db/schema";
import { CANCELLED_BY_LEARNER, invoiceNo, mail, nextNumber, notify } from "./ledger";
import { siteSettings, type OrderRow } from "./state";

const DAY = 86400e3;

export function addPeriod(from: Date, billing: Subscription["billing"]) {
  const d = new Date(from);
  if (billing === "annual") d.setUTCFullYear(d.getUTCFullYear() + 1);
  else d.setUTCMonth(d.getUTCMonth() + 1);
  return d;
}

const liveEnrolment = (userId: string, courseId: string, now: Date) =>
  and(eq(t.enrolments.userId, userId), eq(t.enrolments.courseId, courseId), eq(t.enrolments.status, "active"), or(isNull(t.enrolments.expiresAt), gt(t.enrolments.expiresAt, now)));

/** A permanent enrolment from an order. A course already owned is not duplicated (FR-BUN-07); a membership enrolment is replaced. */
async function enrol(tx: Db, userId: string, courseId: string, source: "purchase" | "bundle" | "free", orderId: string, now: Date): Promise<boolean> {
  const owned = await tx.select({ id: t.enrolments.id, source: t.enrolments.source }).from(t.enrolments).where(liveEnrolment(userId, courseId, now));
  if (owned.some((e) => e.source !== "membership")) return false;
  const [course] = await tx.select({ accessDays: t.courses.accessDays }).from(t.courses).where(eq(t.courses.id, courseId)).limit(1);
  if (!course) return false;
  await tx.delete(t.enrolments).where(and(eq(t.enrolments.userId, userId), eq(t.enrolments.courseId, courseId), eq(t.enrolments.source, "membership")));
  // Access that ran out is still marked active; close it so buying the course again can open a new enrolment.
  await tx.update(t.enrolments).set({ status: "expired" }).where(and(eq(t.enrolments.userId, userId), eq(t.enrolments.courseId, courseId), eq(t.enrolments.status, "active"), lte(t.enrolments.expiresAt, now)));
  const inserted = await tx.insert(t.enrolments).values({ userId, courseId, source, orderId, startsAt: now, expiresAt: course.accessDays ? new Date(now.getTime() + course.accessDays * DAY) : null, status: "active" }).onConflictDoNothing().returning({ id: t.enrolments.id });
  if (inserted.length && !owned.length) await tx.update(t.courses).set({ enrolmentCount: sql`${t.courses.enrolmentCount} + 1` }).where(eq(t.courses.id, courseId));
  return inserted.length > 0;
}

/** Every published course for a member until `until`. Courses they own keep their own enrolment; progress is never touched. */
export async function grantMembershipAccess(tx: Db, userId: string, until: Date, now: Date) {
  await tx.execute(sql`
    update enrolments set status = 'active', expires_at = ${until.toISOString()}::timestamptz
    where user_id = ${userId} and source = 'membership' and course_id in (select id from courses where status = 'published')`);
  await tx.execute(sql`
    insert into enrolments (user_id, course_id, source, starts_at, expires_at, status)
    select ${userId}, c.id, 'membership', ${now.toISOString()}::timestamptz, ${until.toISOString()}::timestamptz, 'active' from courses c
    where c.status = 'published' and not exists (
      select 1 from enrolments e where e.user_id = ${userId} and e.course_id = c.id
        and (e.source = 'membership' or (e.status = 'active' and (e.expires_at is null or e.expires_at > ${now.toISOString()}::timestamptz))))`);
}

/** Membership courses lock; progress stays and comes back on renewal (FR-SUB-08). */
export async function endMembershipAccess(tx: Db, userId: string, status: "expired" | "revoked") {
  await tx.update(t.enrolments).set({ status }).where(and(eq(t.enrolments.userId, userId), eq(t.enrolments.source, "membership"), eq(t.enrolments.status, "active")));
}

/**
 * Starts or extends a membership. Paying inside the grace period continues from the old period end (no gap, no free
 * days); after expiry it starts again from now. The plan and billing period take the new values.
 */
export async function activateMembership(tx: Db, userId: string, planId: string, billing: Subscription["billing"], orderId: string | null, now: Date) {
  const [sub] = await tx.select().from(t.subscriptions).where(eq(t.subscriptions.userId, userId)).for("update").limit(1);
  const stillOn = sub && sub.status !== "expired" && (sub.status === "active" ? sub.currentPeriodEnd > now : sub.currentPeriodEnd.getTime() + GRACE_DAYS * DAY > now.getTime());
  const end = addPeriod(stillOn ? sub.currentPeriodEnd : now, billing);
  const values = { planId, billing, status: "active", currentPeriodEnd: end, cancelAtPeriodEnd: false, orderId };
  if (sub) await tx.update(t.subscriptions).set({ ...values, ...(stillOn ? {} : { startedAt: now }) }).where(eq(t.subscriptions.id, sub.id));
  else await tx.insert(t.subscriptions).values({ userId, startedAt: now, ...values });
  const [plan] = await tx.select({ includesAllCourses: t.plans.includesAllCourses }).from(t.plans).where(eq(t.plans.id, planId)).limit(1);
  if (plan?.includesAllCourses) await grantMembershipAccess(tx, userId, end, now);
  return end;
}

/**
 * Confirms a paid mentoring booking. The mentor row is locked first, as when booking, so this cannot race a new booking.
 * The booking is confirmed only if it is still ahead, the learner did not cancel it, and nobody else holds the time (a
 * confirmed booking or an unpaid one inside its 30-minute hold, buffer included). Otherwise nothing is given and the
 * payment is flagged for a refund. This covers late payments after a hold ran out.
 */
async function confirmBooking(tx: Db, bookingId: string, userId: string, orderId: string, orderNote: string | null, now: Date): Promise<boolean> {
  const [peek] = await tx.select({ mentorId: t.bookings.mentorId }).from(t.bookings).where(and(eq(t.bookings.id, bookingId), eq(t.bookings.userId, userId))).limit(1);
  if (!peek) return false;
  const [mentor] = await tx.select({ bufferMin: t.mentors.bufferMin }).from(t.mentors).where(eq(t.mentors.userId, peek.mentorId)).for("update").limit(1);
  const [b] = await tx.select().from(t.bookings).where(eq(t.bookings.id, bookingId)).for("update").limit(1);
  if (b.status !== "pending_payment" && b.status !== "cancelled") return false;
  if (b.startsAt <= now || (b.status === "cancelled" && orderNote === CANCELLED_BY_LEARNER)) return false;
  const pad = (mentor?.bufferMin ?? 0) * 60_000;
  const from = new Date(b.startsAt.getTime() - pad);
  const to = new Date(b.startsAt.getTime() + b.durationMin * 60_000 + pad);
  const clash = await tx.select({ id: t.bookings.id }).from(t.bookings).where(and(
    eq(t.bookings.mentorId, b.mentorId), ne(t.bookings.id, b.id), lt(t.bookings.startsAt, to),
    sql`${t.bookings.startsAt} + make_interval(mins => ${t.bookings.durationMin}) > ${from.toISOString()}::timestamptz`,
    or(eq(t.bookings.status, "booked"), and(eq(t.bookings.status, "pending_payment"), gt(t.bookings.createdAt, new Date(now.getTime() - HOLD_MINUTES * 60_000)))),
  )).limit(1);
  if (clash.length) return false;
  await tx.update(t.bookings).set({ status: "booked", orderId, cancelledAt: null }).where(eq(t.bookings.id, bookingId));
  return true;
}

/** A paid ticket: a seat, unless the session was cancelled or is over by the time the payment arrives (then it is flagged for a refund). */
async function seatTicket(tx: Db, sessionId: string, user: { id: string; fullName: string; email: string }, now: Date): Promise<boolean> {
  const [s] = await tx.select().from(t.liveSessions).where(eq(t.liveSessions.id, sessionId)).for("update").limit(1);
  if (!s || s.access !== "paid" || s.status === "cancelled" || s.status === "ended" || s.startsAt.getTime() + s.durationMin * 60_000 <= now.getTime()) return false;
  const reg = await tx.insert(t.sessionRegistrations).values({ sessionId, userId: user.id, name: user.fullName, email: user.email, status: "registered", createdAt: now }).onConflictDoNothing().returning({ id: t.sessionRegistrations.id });
  if (!reg.length) return false;
  await tx.update(t.liveSessions).set({ registered: sql`${t.liveSessions.registered} + 1` }).where(eq(t.liveSessions.id, sessionId));
  return true;
}

export interface FulfilResult { order: OrderRow; granted: number }

/**
 * Marks an order paid and gives access at once (FR-PAY-06): enrolments, session tickets, mentoring bookings, memberships.
 * The order row is locked first, so of two callers at the same moment (webhook and browser callback) exactly one fulfils;
 * the other gets null. The invoice number is taken inside the same transaction, so a failure leaves no gap.
 */
export async function fulfil(tx: Db, orderId: string, pay: { method: string; paymentRef?: string }, now: Date): Promise<FulfilResult | null> {
  const [order] = await tx.select().from(t.orders).where(eq(t.orders.id, orderId)).for("update").limit(1);
  if (!order || !["pending", "failed", "expired"].includes(order.status)) return null;
  const settings = await siteSettings(tx);
  const invoice = order.totalPaise > 0 ? invoiceNo(await nextNumber(tx, "invoice"), now) : null;
  const [paid] = await tx.update(t.orders).set({ status: "paid", paidAt: now, method: pay.method, paymentRef: pay.paymentRef ?? order.paymentRef, failureReason: null, invoiceNo: invoice, seller: invoice ? settings.tax : null, expiresAt: null })
    .where(eq(t.orders.id, orderId)).returning();
  if (order.couponCode) {
    const [coupon] = await tx.update(t.coupons).set({ used: sql`${t.coupons.used} + 1` }).where(eq(t.coupons.code, order.couponCode)).returning({ id: t.coupons.id, used: t.coupons.used, usageLimit: t.coupons.usageLimit });
    if (coupon) await tx.insert(t.couponRedemptions).values({ couponId: coupon.id, userId: order.userId, orderId }).onConflictDoNothing();
    // Only a payment that arrives after its order expired can get here; the customer paid, so it is honoured and recorded.
    if (coupon?.usageLimit != null && coupon.used > coupon.usageLimit) await recordAudit(tx, { actorId: null, action: "coupon.over_limit", entity: `Coupon ${order.couponCode}`, detail: `Order ${order.orderNo} took use ${coupon.used} of ${coupon.usageLimit}.` });
  }

  const items = await tx.select().from(t.orderItems).where(eq(t.orderItems.orderId, orderId));
  const [user] = await tx.select().from(t.users).where(eq(t.users.id, order.userId)).limit(1);
  let granted = 0;
  for (const item of items) {
    if (item.type === "course") granted += Number(await enrol(tx, user.id, item.refId, order.totalPaise === 0 ? "free" : "purchase", orderId, now));
    else if (item.type === "bundle") {
      const links = await tx.select({ courseId: t.bundleCourses.courseId }).from(t.bundleCourses).where(eq(t.bundleCourses.bundleId, item.refId));
      for (const l of links) granted += Number(await enrol(tx, user.id, l.courseId, "bundle", orderId, now));
    } else if (item.type === "session") {
      granted += Number(await seatTicket(tx, item.refId, user, now));
    } else if (item.type === "mentoring") {
      granted += Number(await confirmBooking(tx, item.refId, user.id, orderId, order.failureReason, now));
    } else if (item.type === "membership") {
      await activateMembership(tx, user.id, item.refId, (item.billing as Subscription["billing"]) ?? "monthly", orderId, now);
      granted++;
    }
  }

  const paidText = order.totalPaise ? `We received your payment for order ${order.orderNo}.` : `Order ${order.orderNo} is complete.`;
  await notify(tx, user.id, order.totalPaise ? "Order confirmed" : "You're enrolled", paidText, `/orders/${order.orderNo}`);
  await mail(tx, (order.billing as { email?: string }).email ?? user.email, "orders.confirmed", { name: user.fullName, orderNo: order.orderNo, invoiceLine: invoice ? ` Invoice ${invoice} is in your order history.` : "" }, now);
  invalidatePublic(); // enrolment counts and session seats changed
  return { order: paid, granted };
}

/** Takes back what one refunded item gave (FR-REF-06). Progress is kept. */
export async function revokeItem(tx: Db, order: OrderRow, key: string, now: Date) {
  const [type, id] = key.split(":");
  if (type === "course") {
    await tx.update(t.enrolments).set({ status: "revoked" }).where(and(eq(t.enrolments.orderId, order.id), eq(t.enrolments.courseId, id)));
  } else if (type === "bundle") {
    const links = await tx.select({ courseId: t.bundleCourses.courseId }).from(t.bundleCourses).where(eq(t.bundleCourses.bundleId, id));
    if (links.length) await tx.update(t.enrolments).set({ status: "revoked" }).where(and(eq(t.enrolments.orderId, order.id), inArray(t.enrolments.courseId, links.map((l) => l.courseId))));
  } else if (type === "session") {
    const cancelled = await tx.update(t.sessionRegistrations).set({ status: "cancelled" }).where(and(eq(t.sessionRegistrations.sessionId, id), eq(t.sessionRegistrations.userId, order.userId), eq(t.sessionRegistrations.status, "registered"))).returning({ id: t.sessionRegistrations.id });
    if (cancelled.length) await tx.update(t.liveSessions).set({ registered: sql`greatest(${t.liveSessions.registered} - 1, 0)` }).where(eq(t.liveSessions.id, id));
  } else if (type === "mentoring") {
    await tx.update(t.bookings).set({ status: "cancelled", cancelledAt: now }).where(and(eq(t.bookings.id, id), inArray(t.bookings.status, ["booked", "pending_payment"])));
  } else if (type === "membership") {
    await tx.update(t.subscriptions).set({ status: "expired", cancelAtPeriodEnd: true }).where(eq(t.subscriptions.userId, order.userId));
    await endMembershipAccess(tx, order.userId, "revoked");
  }
  invalidatePublic();
}
