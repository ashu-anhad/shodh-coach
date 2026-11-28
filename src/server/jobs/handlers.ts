import { renewMemberships } from "../commerce/membership";
import { sweepPendingOrders } from "../commerce/orders";
import { pushRefundToGateway } from "../commerce/refunds";
import { emailLog } from "../db/schema";
import { sendReminders } from "../live/reminders";
import { escalateOverdue } from "../support/doubts";
import type { Handlers } from "./runner";

/** The job kinds the app can run. Every handler is safe to run twice. */
export const handlers: Handlers = {
  noop: async () => {},
  "orders.expire": async (_job, { db, providers }) => void (await sweepPendingOrders(db, providers.payments, providers.clock.now())),
  "memberships.renew": async (_job, { db, providers }) => void (await renewMemberships(db, providers.clock.now())),
  "sessions.remind": async (_job, { db, providers }) => void (await sendReminders(db, providers.clock.now())),
  "doubts.sla": async (_job, { db, providers }) => void (await escalateOverdue(db, providers.clock.now())),
  "payments.refund": async (job, { db, providers }) => pushRefundToGateway(db, providers.payments, String(job.payload.refundId)),
  "email.send": async (job, { db, providers }) => {
    const { to, subject, text, template } = job.payload as { to: string; subject: string; text: string; template?: string };
    try {
      const { id } = await providers.email.send({ to, subject, text });
      await db.insert(emailLog).values({ toAddress: to, subject, template, status: "sent", providerId: id });
    } catch (e) {
      await db.insert(emailLog).values({ toAddress: to, subject, template, status: "failed", error: e instanceof Error ? e.message : String(e) });
      throw e; // the runner retries with back-off
    }
  },
};
