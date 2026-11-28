import { api, loadMine } from "../api/client";
import { API_MODE } from "../api/mode";
import { GRACE_DAYS, isEnrolmentLive, membershipOf } from "../selectors";
import { mutate, store } from "../store";
import type { AppState, Subscription, User } from "../types";
import { AppError, delay, nowIso, uid } from "./base";
import { recordPaidOrder } from "./orders";

const addPeriod = (from: Date, billing: Subscription["billing"]) => {
  const d = new Date(from);
  if (billing === "annual") d.setUTCFullYear(d.getUTCFullYear() + 1);
  else d.setUTCMonth(d.getUTCMonth() + 1);
  return d.toISOString();
};

/** Gives the member every published course until the period ends. A course they bought keeps its own enrolment. */
function grantMembershipAccess(d: AppState, userId: string, until: string) {
  for (const course of d.courses.filter((c) => c.status === "published")) {
    const mine = d.enrolments.filter((e) => e.userId === userId && e.courseId === course.id);
    if (mine.some((e) => e.source !== "membership" && isEnrolmentLive(e))) continue;
    const old = mine.find((e) => e.source === "membership");
    if (old) {
      old.status = "active";
      old.expiresAt = until;
    } else {
      d.enrolments.push({ id: uid("e"), userId, courseId: course.id, source: "membership", startsAt: nowIso(), expiresAt: until, status: "active" });
    }
  }
}

/** On expiry the membership courses lock but progress is kept, and returns on renewal (FR-SUB-08). */
function removeMembershipAccess(d: AppState, userId: string) {
  for (const e of d.enrolments) if (e.userId === userId && e.source === "membership" && e.status === "active") e.status = "expired";
}

/** Called when a membership order is paid. */
export function activateSubscription(d: AppState, userId: string, planId: string, billing: Subscription["billing"], orderId?: string) {
  const existing = d.subscriptions.find((s) => s.userId === userId);
  const base = existing && existing.status !== "expired" && new Date(existing.currentPeriodEnd) > new Date() ? new Date(existing.currentPeriodEnd) : new Date();
  const end = addPeriod(base, billing);
  if (existing) Object.assign(existing, { planId, billing, status: "active", currentPeriodEnd: end, cancelAtPeriodEnd: false, orderId });
  else d.subscriptions.push({ id: uid("sub"), userId, planId, billing, status: "active", startedAt: nowIso(), currentPeriodEnd: end, cancelAtPeriodEnd: false, orderId });
  grantMembershipAccess(d, userId, end);
}

function me(): User {
  const s = store.getState();
  const user = s.users.find((u) => u.id === s.sessionUserId);
  if (!user) throw new AppError("unauthenticated", "Log in to continue.", 401);
  return user;
}

const mySub = (userId: string) => store.getState().subscriptions.find((s) => s.userId === userId && s.status !== "expired");

export async function cancelRenewal(): Promise<void> {
  if (API_MODE) return void (await api("POST", "/api/me/membership", { autoRenew: false }), await loadMine());
  await delay(200);
  const user = me();
  if (!mySub(user.id)) throw new AppError("no_subscription", "You don't have an active membership.", 404);
  mutate((d) => {
    const sub = d.subscriptions.find((s) => s.userId === user.id);
    if (!sub) return;
    sub.cancelAtPeriodEnd = true;
    d.mailbox.unshift({ id: uid("m"), to: user.email, createdAt: nowIso(), subject: "Your membership will not renew", body: `Access continues until ${new Date(sub.currentPeriodEnd).toDateString()}.`, link: "/membership" });
  });
}

export async function resumeRenewal(): Promise<void> {
  if (API_MODE) return void (await api("POST", "/api/me/membership", { autoRenew: true }), await loadMine());
  await delay(200);
  const user = me();
  mutate((d) => {
    const sub = d.subscriptions.find((s) => s.userId === user.id && s.status !== "expired");
    if (sub) sub.cancelAtPeriodEnd = false;
  });
}

/** Closes subscriptions whose period has ended: cancelled ones, and past-due ones whose grace period is over. */
export function settleSubscriptions(now = new Date()) {
  if (API_MODE) return; // the server's hourly job renews and expires memberships
  const s = store.getState();
  const due = s.subscriptions.filter((x) => x.status !== "expired" && !membershipOf([x], x.userId, now));
  const renewing = s.subscriptions.filter((x) => x.status === "active" && !x.cancelAtPeriodEnd && new Date(x.currentPeriodEnd) <= now);
  if (!due.length && !renewing.length) return;
  mutate((d) => {
    for (const x of d.subscriptions) {
      if (x.status === "expired") continue;
      const ended = new Date(x.currentPeriodEnd) <= now;
      if (ended && x.status === "active" && !x.cancelAtPeriodEnd) {
        // Auto-renewal: the prototype's gateway always succeeds, so the period simply rolls on.
        x.currentPeriodEnd = addPeriod(new Date(x.currentPeriodEnd), x.billing);
        grantMembershipAccess(d, x.userId, x.currentPeriodEnd);
      } else if (!membershipOf([x], x.userId, now)) {
        x.status = "expired";
        removeMembershipAccess(d, x.userId);
      }
    }
  });
}

/** Prototype control: pretend the gateway charged the renewal (or failed to). */
export async function simulateRenewal(success: boolean): Promise<void> {
  if (API_MODE) throw new AppError("demo_only", "Billing simulation is only available in the demo.", 400);
  await delay(300);
  const user = me();
  const sub = mySub(user.id);
  if (!sub) throw new AppError("no_subscription", "You don't have a membership.", 404);
  const plan = store.getState().plans.find((p) => p.id === sub.planId)!;
  mutate((d) => {
    const x = d.subscriptions.find((s) => s.id === sub.id)!;
    if (success) {
      x.currentPeriodEnd = addPeriod(new Date(x.currentPeriodEnd), x.billing);
      x.status = "active";
      grantMembershipAccess(d, user.id, x.currentPeriodEnd);
      recordPaidOrder(d, user, [{ type: "membership", id: plan.id, title: `${plan.name} membership`, billing: x.billing, unitPaise: x.billing === "annual" ? plan.annualPaise : plan.monthlyPaise, discountPaise: 0, totalPaise: x.billing === "annual" ? plan.annualPaise : plan.monthlyPaise }], "upi");
    } else {
      x.status = "past_due";
      const until = new Date(new Date(x.currentPeriodEnd).getTime() + GRACE_DAYS * 86400e3).toISOString();
      for (const e of d.enrolments) if (e.userId === user.id && e.source === "membership" && e.status === "active") e.expiresAt = until;
      d.mailbox.unshift({ id: uid("m"), to: user.email, createdAt: nowIso(), subject: "We could not renew your membership", body: `We'll retry for ${GRACE_DAYS} days. Update your payment method to keep access.`, link: "/membership" });
      d.notifications.unshift({ id: uid("n"), userId: user.id, category: "orders", title: "Membership payment failed", body: `Access continues for ${GRACE_DAYS} more days while we retry.`, href: "/membership", createdAt: nowIso(), read: false });
    }
  });
}

/** Prototype control: jump past the end of the period (and the grace period) to see the expired state. */
export async function simulateExpiry(): Promise<void> {
  if (API_MODE) throw new AppError("demo_only", "Billing simulation is only available in the demo.", 400);
  await delay(200);
  const user = me();
  mutate((d) => {
    const x = d.subscriptions.find((s) => s.userId === user.id && s.status !== "expired");
    if (!x) return;
    x.cancelAtPeriodEnd = true;
    x.currentPeriodEnd = new Date(Date.now() - (GRACE_DAYS + 1) * 86400e3).toISOString();
    x.status = "expired";
    removeMembershipAccess(d, user.id);
  });
}
