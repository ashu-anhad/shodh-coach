import { and, desc, eq, inArray, lte, sql } from "drizzle-orm";

import { AppError } from "~/lib/errors";
import { DEFAULT_GST_BP } from "~/lib/pricing";
import { GRACE_DAYS } from "~/lib/selectors";
import type { Billing } from "~/lib/types";
import { recordAudit } from "../audit";
import type { Db } from "../db/client";
import * as t from "../db/schema";
import { activateMembership, endMembershipAccess, grantMembershipAccess } from "./fulfil";
import { insertOrder, mail, notify, rupees } from "./ledger";
import { siteSettings, toSubscription } from "./state";

const DAY = 86400e3;

/** Turn auto-renewal off (access continues to the period end) or back on (FR-SUB-04). */
export async function setAutoRenew(db: Db, userId: string, on: boolean, now = new Date()) {
  const [sub] = await db.select().from(t.subscriptions).where(eq(t.subscriptions.userId, userId)).limit(1);
  if (!sub || sub.status === "expired") throw new AppError("no_subscription", "You don't have an active membership.", 404);
  const [saved] = await db.update(t.subscriptions).set({ cancelAtPeriodEnd: !on }).where(eq(t.subscriptions.id, sub.id)).returning();
  if (!on) {
    const [user] = await db.select({ email: t.users.email }).from(t.users).where(eq(t.users.id, userId)).limit(1);
    await mail(db, user.email, "Your membership will not renew", `Access continues until ${sub.currentPeriodEnd.toDateString()}.`, "membership.cancelled", now);
  }
  return toSubscription(saved);
}

async function lastBilling(db: Db, userId: string): Promise<Billing> {
  const [o] = await db.select({ billing: t.orders.billing }).from(t.orders).where(and(eq(t.orders.userId, userId), inArray(t.orders.status, ["paid", "partially_refunded"]), sql`${t.orders.totalPaise} > 0`)).orderBy(desc(t.orders.paidAt)).limit(1);
  if (o) return o.billing as Billing;
  const [user] = await db.select().from(t.users).where(eq(t.users.id, userId)).limit(1);
  return { name: user.fullName, email: user.email, stateCode: (await siteSettings(db)).tax.stateCode, address: "Address not provided" };
}

/**
 * Hourly job (FR-SUB-05..08). At the period end a cancelled membership expires. One that renews gets a renewal order to pay
 * and becomes past due with 3 days of grace (access continues); paying it restores the membership with no gap. After the
 * grace period it expires: membership courses lock and progress is kept. Members also get courses published since they
 * joined. Each step changes the status first, so running the job twice does nothing new.
 */
export async function renewMemberships(db: Db, now = new Date()) {
  const summary = { renewalOrders: 0, expired: 0 };
  const ended = await db.select().from(t.subscriptions).where(and(eq(t.subscriptions.status, "active"), lte(t.subscriptions.currentPeriodEnd, now)));
  for (const sub of ended) {
    await db.transaction(async (tx) => {
      const [user] = await tx.select({ email: t.users.email }).from(t.users).where(eq(t.users.id, sub.userId)).limit(1);
      if (sub.cancelAtPeriodEnd) {
        const [done] = await tx.update(t.subscriptions).set({ status: "expired" }).where(and(eq(t.subscriptions.id, sub.id), eq(t.subscriptions.status, "active"))).returning({ id: t.subscriptions.id });
        if (!done) return;
        await endMembershipAccess(tx, sub.userId, "expired");
        await notify(tx, sub.userId, "Your membership has ended", "Membership courses are locked. Your progress is kept if you rejoin.", "/membership");
        summary.expired++;
        return;
      }
      const [due] = await tx.update(t.subscriptions).set({ status: "past_due" }).where(and(eq(t.subscriptions.id, sub.id), eq(t.subscriptions.status, "active"))).returning({ id: t.subscriptions.id });
      if (!due) return;
      const graceEnd = new Date(sub.currentPeriodEnd.getTime() + GRACE_DAYS * DAY);
      await tx.update(t.enrolments).set({ expiresAt: graceEnd }).where(and(eq(t.enrolments.userId, sub.userId), eq(t.enrolments.source, "membership"), eq(t.enrolments.status, "active")));
      const [plan] = await tx.select().from(t.plans).where(eq(t.plans.id, sub.planId)).limit(1);
      const price = sub.billing === "annual" ? plan.annualPaise : plan.monthlyPaise;
      const order = await insertOrder(tx, { userId: sub.userId, kind: "renewal", items: [{ type: "membership", id: plan.id, title: `${plan.name} membership`, billing: sub.billing as "monthly", unitPaise: price, discountPaise: 0, totalPaise: price, gstRateBp: DEFAULT_GST_BP }], billing: await lastBilling(tx, sub.userId), expiresAt: graceEnd, now });
      await notify(tx, sub.userId, "Renew your membership", `Pay ${rupees(price)} within ${GRACE_DAYS} days to keep access.`, `/checkout/${order.orderNo}/status`);
      await mail(tx, user.email, "Renew your membership", `Your ${plan.name} membership is due for renewal. Pay ${rupees(price)} for order ${order.orderNo} within ${GRACE_DAYS} days to keep access. Your courses stay open until then.`, "membership.renewal_due", now);
      summary.renewalOrders++;
    });
  }

  const lapsed = await db.select().from(t.subscriptions).where(and(eq(t.subscriptions.status, "past_due"), lte(t.subscriptions.currentPeriodEnd, new Date(now.getTime() - GRACE_DAYS * DAY))));
  for (const sub of lapsed) {
    await db.transaction(async (tx) => {
      const [done] = await tx.update(t.subscriptions).set({ status: "expired" }).where(and(eq(t.subscriptions.id, sub.id), eq(t.subscriptions.status, "past_due"))).returning({ id: t.subscriptions.id });
      if (!done) return;
      await endMembershipAccess(tx, sub.userId, "expired");
      await notify(tx, sub.userId, "Your membership has expired", "We could not renew it. Membership courses are locked; your progress is kept if you rejoin.", "/membership");
      summary.expired++;
    });
  }

  // Courses published since a member joined.
  const active = await db.select().from(t.subscriptions).where(eq(t.subscriptions.status, "active"));
  for (const sub of active) {
    const [plan] = await db.select({ all: t.plans.includesAllCourses }).from(t.plans).where(eq(t.plans.id, sub.planId)).limit(1);
    if (plan?.all) await grantMembershipAccess(db, sub.userId, sub.currentPeriodEnd, now);
  }
  return summary;
}

// ---- Finance ----

export async function adminGrantMembership(db: Db, actorId: string, input: { email: string; planId: string; billing: "monthly" | "annual" }, now = new Date()) {
  const [user] = await db.select().from(t.users).where(sql`lower(${t.users.email}) = lower(${input.email.trim()})`).limit(1);
  if (!user) throw new AppError("no_user", "No learner has this email address.", 404);
  const [plan] = await db.select().from(t.plans).where(eq(t.plans.id, input.planId)).limit(1);
  if (!plan) throw new AppError("plan", "Choose a plan.", 422);
  await db.transaction(async (tx) => {
    await activateMembership(tx, user.id, plan.id, input.billing, null, now);
    await recordAudit(tx, { actorId, action: "membership.granted", entity: `User ${user.email}`, detail: `${plan.id} ${input.billing}` });
  });
}

export async function adminCancelSubscription(db: Db, actorId: string, subId: string, immediately: boolean) {
  await db.transaction(async (tx) => {
    const [sub] = await tx.update(t.subscriptions).set(immediately ? { status: "expired", cancelAtPeriodEnd: true } : { cancelAtPeriodEnd: true }).where(eq(t.subscriptions.id, subId)).returning();
    if (!sub) throw new AppError("not_found", "Subscription not found.", 404);
    if (immediately) await endMembershipAccess(tx, sub.userId, "expired");
    await recordAudit(tx, { actorId, action: "membership.cancelled", entity: `Subscription ${sub.id}`, detail: immediately ? "Ended now" : "Ends at the period end" });
  });
}
