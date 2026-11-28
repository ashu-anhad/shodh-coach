import { and, eq, gt, inArray, lte } from "drizzle-orm";

import type { Db } from "../db/client";
import * as t from "../db/schema";
import { istText, notifyUser, queueEmail, wantsEmail } from "../messages";

const HOUR = 3600e3;

/** The two reminders (FR-LIVE-09, FR-SUP-15). Each is due from `lead` before the start until the next one is due. */
const KINDS = [
  { kind: "24h", lead: 24 * HOUR, until: 1 * HOUR, text: "tomorrow" },
  { kind: "1h", lead: 1 * HOUR, until: 0, text: "in about an hour" },
] as const;

/**
 * Which reminder is due now for something starting at `start`, booked at `bookedAt`. A reminder is skipped when the
 * booking came after it would have gone out (someone registering 3 hours before gets only the 1-hour one), and a missed
 * 24-hour reminder is not sent once the 1-hour one is due.
 */
export function dueReminder(start: Date, bookedAt: Date, now: Date) {
  const left = start.getTime() - now.getTime();
  return KINDS.find((k) => left <= k.lead && left > k.until && bookedAt.getTime() <= start.getTime() - k.lead);
}

/** `subject` and `text` are the in-app notification; the email comes from the `live.reminder` or `mentoring.reminder` template with `vars`. */
interface Reminder { key: string; userId: string | null; email: string; subject: string; text: string; href: string; category: "live" | "mentoring"; vars: Record<string, string> }

/**
 * Sends one reminder exactly once. Its key is inserted first, in the same transaction as the email job and the notification:
 * if the key is already there (an earlier run, or a second runner at the same moment), nothing is sent.
 */
async function sendOnce(db: Db, r: Reminder, prefs: unknown, now: Date): Promise<boolean> {
  return db.transaction(async (tx) => {
    const fresh = await tx.insert(t.remindersSent).values({ key: r.key, createdAt: now }).onConflictDoNothing().returning({ key: t.remindersSent.key });
    if (!fresh.length) return false;
    if (wantsEmail(prefs, r.category)) await queueEmail(tx, r.email, r.category === "live" ? "live.reminder" : "mentoring.reminder", r.vars, now);
    if (r.userId) await notifyUser(tx, r.userId, r.category, r.subject, r.text, r.href);
    return true;
  });
}

/** Job `sessions.remind` (every 15 minutes): reminders for live sessions and mentoring bookings in the next 24 hours. */
export async function sendReminders(db: Db, now = new Date()): Promise<number> {
  const horizon = new Date(now.getTime() + 24 * HOUR);
  let sent = 0;

  const regs = await db.select({ reg: t.sessionRegistrations, s: t.liveSessions }).from(t.sessionRegistrations).innerJoin(t.liveSessions, eq(t.liveSessions.id, t.sessionRegistrations.sessionId))
    .where(and(eq(t.sessionRegistrations.status, "registered"), inArray(t.liveSessions.status, ["scheduled", "live"]), gt(t.liveSessions.startsAt, now), lte(t.liveSessions.startsAt, horizon)));
  const userIds = [...new Set(regs.map((r) => r.reg.userId).filter((x): x is string => !!x))];

  const bookings = await db.select().from(t.bookings).where(and(eq(t.bookings.status, "booked"), gt(t.bookings.startsAt, now), lte(t.bookings.startsAt, horizon)));
  for (const b of bookings) userIds.push(b.userId, b.mentorId);
  const people = userIds.length ? await db.select({ id: t.users.id, email: t.users.email, fullName: t.users.fullName, prefs: t.users.notifPrefs }).from(t.users).where(inArray(t.users.id, [...new Set(userIds)])) : [];
  const person = (id: string | null) => people.find((p) => p.id === id);

  for (const { reg, s } of regs) {
    const due = dueReminder(s.startsAt, reg.createdAt, now);
    if (!due) continue;
    const subject = `Reminder: ${s.title} starts ${due.text}`;
    const text = `${s.title} starts at ${istText(s.startsAt)}. The join link appears on the session page 15 minutes before the start.`;
    sent += Number(await sendOnce(db, { key: `session:${reg.id}:${s.startsAt.toISOString()}:${due.kind}`, userId: reg.userId, email: reg.email, subject, text, href: `/live/${s.slug}`, category: "live", vars: { name: reg.name, session: s.title, time: istText(s.startsAt), due: due.text } }, person(reg.userId)?.prefs, now));
  }

  for (const b of bookings) {
    const due = dueReminder(b.startsAt, b.createdAt, now);
    if (!due) continue;
    const learner = person(b.userId);
    const mentor = person(b.mentorId);
    if (!learner || !mentor) continue;
    const when = istText(b.startsAt);
    sent += Number(await sendOnce(db, { key: `booking:${b.id}:${b.startsAt.toISOString()}:${due.kind}:learner`, userId: b.userId, email: learner.email, subject: `Reminder: mentoring with ${mentor.fullName} ${due.text}`, text: `Your ${b.durationMin}-minute session is at ${when}. The meeting link is on your Mentoring page.`, href: "/mentoring", category: "mentoring", vars: { name: learner.fullName, with: mentor.fullName, time: when, due: due.text, duration: String(b.durationMin), where: "The meeting link is on your Mentoring page." } }, learner.prefs, now));
    sent += Number(await sendOnce(db, { key: `booking:${b.id}:${b.startsAt.toISOString()}:${due.kind}:mentor`, userId: b.mentorId, email: mentor.email, subject: `Reminder: mentoring with ${learner.fullName} ${due.text}`, text: `The ${b.durationMin}-minute session is at ${when}. The agenda is in the studio.`, href: "/studio/mentoring", category: "mentoring", vars: { name: mentor.fullName, with: learner.fullName, time: when, due: due.text, duration: String(b.durationMin), where: "The agenda is in the studio." } }, mentor.prefs, now));
  }
  return sent;
}
