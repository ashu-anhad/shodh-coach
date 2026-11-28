import { eq } from "drizzle-orm";

import type { NotifCategory } from "~/lib/types";
import type { Db } from "./db/client";
import * as t from "./db/schema";
import { enqueue } from "./jobs/runner";

/** An in-app notification (the bell). */
export async function notifyUser(db: Pick<Db, "insert">, userId: string, category: NotifCategory, title: string, body: string, href?: string) {
  await db.insert(t.notifications).values({ userId, category, title, body, href: href ?? null });
}

/** Queues an email; the job runner sends it and retries with back-off, so a provider outage never blocks the change itself. */
export async function queueEmail(db: Pick<Db, "insert">, to: string, subject: string, text: string, template: string, now: Date) {
  await enqueue(db, "email.send", { to, subject, text, template }, now);
}

/** Whether someone left email on for a category in their notification preferences (on unless they switched it off). */
export const wantsEmail = (prefs: unknown, category: NotifCategory) => (prefs as Record<string, Record<string, boolean>> | null)?.[category]?.email !== false;

export async function userById(db: Db, id: string) {
  const [u] = await db.select().from(t.users).where(eq(t.users.id, id)).limit(1);
  return u;
}

/** Shows a time in IST in emails, where the reader's own zone is not known. */
export const istText = (d: Date) => `${new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" }).format(d)} IST`;
