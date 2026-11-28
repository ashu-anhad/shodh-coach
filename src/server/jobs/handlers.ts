import { renewMemberships } from "../commerce/membership";
import { sweepPendingOrders } from "../commerce/orders";
import { pushRefundToGateway } from "../commerce/refunds";
import { emailLog } from "../db/schema";
import { sendReminders } from "../live/reminders";
import { escalateOverdue } from "../support/doubts";
import { renderTemplate } from "../templates";
import type { Handlers } from "./runner";

/** The job kinds the app can run. Every handler is safe to run twice. */
export const handlers: Handlers = {
  noop: async () => {},
  "orders.expire": async (_job, { db, providers }) => void (await sweepPendingOrders(db, providers.payments, providers.clock.now())),
  "memberships.renew": async (_job, { db, providers }) => void (await renewMemberships(db, providers.clock.now())),
  "sessions.remind": async (_job, { db, providers }) => void (await sendReminders(db, providers.clock.now())),
  "doubts.sla": async (_job, { db, providers }) => void (await escalateOverdue(db, providers.clock.now())),
  "payments.refund": async (job, { db, providers }) => pushRefundToGateway(db, providers.payments, String(job.payload.refundId)),
  /** A replaced or removed video is deleted from Mux (retried if Mux is down; deleting twice is harmless). */
  "video.delete": async (job, { providers }) => providers.video.deleteAsset(String(job.payload.assetId)),
  "email.send": async (job, { db, providers }) => {
    const p = job.payload as { to: string; template?: string; vars?: Record<string, string>; subject?: string; text?: string };
    let { subject, text } = p;
    if (p.vars && p.template) {
      const rendered = await renderTemplate(db, p.template, p.vars);
      if (!rendered) {
        const off = await renderTemplate(db, p.template, p.vars, "email", { evenIfOff: true });
        return void (await db.insert(emailLog).values({ toAddress: p.to, subject: off?.subject ?? p.template, template: p.template, status: "skipped", error: "Template switched off" }));
      }
      ({ subject, text } = rendered);
    }
    const { to, template } = p;
    try {
      const { id } = await providers.email.send({ to, subject: subject ?? "", text: text ?? "", idempotencyKey: `email-${job.id}` });
      await db.insert(emailLog).values({ toAddress: to, subject: subject ?? "", template, status: "sent", providerId: id });
    } catch (e) {
      await db.insert(emailLog).values({ toAddress: to, subject: subject ?? "", template, status: "failed", error: e instanceof Error ? e.message : String(e) });
      throw e; // the runner retries with back-off
    }
  },
};
