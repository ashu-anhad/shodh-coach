import { emailLog } from "../db/schema";
import type { Handlers } from "./runner";

/** The job kinds the app can run. Later phases add renewals, reminders, reconciliation and SLA checks here. */
export const handlers: Handlers = {
  noop: async () => {},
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
