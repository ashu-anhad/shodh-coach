import { eq } from "drizzle-orm";

import { membershipOf } from "~/lib/selectors";
import { tierOf, type PlanTier } from "~/lib/support";
import { toSubscription } from "../commerce/state";
import type { Db } from "../db/client";
import * as t from "../db/schema";

/** The plan of a learner's live membership (grace period included), or undefined. Drives doubt quotas, answer targets and mentoring benefits. */
export async function memberPlan(db: Db, userId: string, now: Date) {
  const [sub] = await db.select().from(t.subscriptions).where(eq(t.subscriptions.userId, userId)).limit(1);
  if (!sub || !membershipOf([toSubscription(sub)], userId, now)) return undefined;
  const [plan] = await db.select().from(t.plans).where(eq(t.plans.id, sub.planId)).limit(1);
  return plan;
}

export const tierFor = async (db: Db, userId: string, now: Date): Promise<PlanTier> => tierOf((await memberPlan(db, userId, now))?.code);

/** The first moment of the IST calendar month that `now` falls in. */
export const istMonthStart = (now: Date) => {
  const ist = new Date(now.getTime() + 5.5 * 3600e3);
  return new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), 1) - 5.5 * 3600e3);
};
