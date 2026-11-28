import { and, desc, eq, gt, gte, inArray, ne, or, sql } from "drizzle-orm";

import { AppError } from "~/lib/errors";
import { availableSlots } from "~/lib/slots";
import { BOOKING_DAYS_AHEAD, CANCEL_FREE_HOURS, checkMeetingUrl, HOLD_MINUTES, MAX_RESCHEDULES, MONTHLY_CREDITS, priceFor } from "~/lib/support";
import type { Billing, Mentor, MentoringBooking, User } from "~/lib/types";
import { invalidatePublic } from "../catalogue/cache";
import { CANCELLED_BY_LEARNER } from "../commerce/ledger";
import { createOrder } from "../commerce/orders";
import { autoRefund } from "../commerce/refunds";
import type { OrderDto } from "../commerce/state";
import type { Db } from "../db/client";
import * as t from "../db/schema";
import { istText, notifyUser, queueEmail, userById } from "../messages";
import { istMonthStart, memberPlan } from "../support/plan";
import { downloadStored, storeUploads, type Upload } from "../uploads";
import type { Viewer } from "./sessions";

type BookingRow = typeof t.bookings.$inferSelect;
type MentorRow = typeof t.mentors.$inferSelect;
const HOUR = 3600e3;

// ---- Rows to browser shapes ----

/** The meeting link shows only on a confirmed booking: the booking's own link, else the mentor's standing link (decision D6). */
export const toBooking = (b: BookingRow, mentorUrl = ""): MentoringBooking => ({
  id: b.id, mentorId: b.mentorId, userId: b.userId, startsAt: b.startsAt.toISOString(), durationMin: b.durationMin as 30 | 60, agenda: b.agenda, attachments: b.attachments,
  attachmentUrls: b.attachments.map((_, i) => (b.fileIds[i] ? `/api/mentoring/bookings/${b.id}/files/${i}` : "")),
  pricePaise: b.pricePaise, paidWith: b.paidWith as MentoringBooking["paidWith"], orderId: b.orderId ?? undefined, status: b.status as MentoringBooking["status"],
  meetingUrl: b.status === "booked" ? b.meetingUrl || mentorUrl : "", notes: b.notes ?? undefined, actionItems: b.actionItems as MentoringBooking["actionItems"], rescheduledCount: b.rescheduledCount,
  createdAt: b.createdAt.toISOString(), cancelledAt: b.cancelledAt?.toISOString(),
});

export const toMentor = (m: MentorRow, withLink = false): Mentor => ({
  userId: m.userId, headline: m.headline, bio: m.bio, expertise: m.expertise, tools: m.tools, languages: m.languages, price30Paise: m.price30Paise, price60Paise: m.price60Paise,
  rating: Number(m.rating), ratingCount: m.ratingCount, weekly: m.weekly as Mentor["weekly"], bufferMin: m.bufferMin, maxPerDay: m.maxPerDay, ...(withLink ? { meetingUrl: m.meetingUrl } : {}),
});

async function withLinks(db: Db, rows: BookingRow[]) {
  const ids = [...new Set(rows.map((b) => b.mentorId))];
  const links = ids.length ? await db.select({ id: t.mentors.userId, url: t.mentors.meetingUrl }).from(t.mentors).where(inArray(t.mentors.userId, ids)) : [];
  return rows.map((b) => toBooking(b, links.find((l) => l.id === b.mentorId)?.url));
}

// ---- Slots ----

/** Bookings that hold a mentor's time: confirmed ones, and unpaid ones for 30 minutes (FR-SUP-14). No names. */
export async function busyFor(db: Db, mentorId: string | null, now: Date, exceptId?: string) {
  const rows = await db.select({ mentorId: t.bookings.mentorId, startsAt: t.bookings.startsAt, durationMin: t.bookings.durationMin }).from(t.bookings).where(and(
    mentorId ? eq(t.bookings.mentorId, mentorId) : undefined,
    exceptId ? ne(t.bookings.id, exceptId) : undefined,
    gt(t.bookings.startsAt, new Date(now.getTime() - 2 * HOUR)),
    or(eq(t.bookings.status, "booked"), and(eq(t.bookings.status, "pending_payment"), gt(t.bookings.createdAt, new Date(now.getTime() - HOLD_MINUTES * 60_000)))),
  ));
  return rows.map((r) => ({ mentorId: r.mentorId, start: r.startsAt.toISOString(), durationMin: r.durationMin }));
}

async function lockMentor(tx: Db, mentorId: string) {
  const [m] = await tx.select().from(t.mentors).where(eq(t.mentors.userId, mentorId)).for("update").limit(1);
  if (!m) throw new AppError("not_found", "Mentor not found.", 404);
  return m;
}

async function slotIsFree(tx: Db, m: MentorRow, start: Date, durationMin: 30 | 60, now: Date, exceptId?: string) {
  const slots = availableSlots({ weekly: m.weekly as Mentor["weekly"], bufferMin: m.bufferMin, maxPerDay: m.maxPerDay }, now, BOOKING_DAYS_AHEAD, durationMin, await busyFor(tx, m.userId, now, exceptId));
  return slots.some((s) => new Date(s.start).getTime() === start.getTime());
}

// ---- What the learner does (FR-SUP-14..17) ----

export interface NewBooking { mentorId: string; start: string; durationMin: 30 | 60; agenda: string; acceptIntegrity: boolean; useCredit: boolean }

/** Billing details for a mentoring order: the learner's last ones, or their name and email. */
async function billingFor(db: Db, user: typeof t.users.$inferSelect) {
  const [last] = await db.select({ billing: t.orders.billing }).from(t.orders).where(eq(t.orders.userId, user.id)).orderBy(desc(t.orders.createdAt)).limit(1);
  const b = last?.billing as Billing | undefined;
  const profile = user.profile as User["profile"] | null;
  return { name: b?.name ?? user.fullName, email: b?.email ?? user.email, stateCode: b?.stateCode ?? "27", address: b?.address ?? (profile?.institution || "Address not provided"), gstin: b?.gstin, acceptTerms: true as const };
}

/**
 * Books a slot. The mentor row is locked so two learners can never take the same time. With an included session (Premium,
 * one a month) it is booked at once; otherwise it waits for payment as an order, holding the slot for 30 minutes.
 */
export async function book(db: Db, userId: string, input: NewBooking, files: Upload[], now = new Date()): Promise<{ booking: MentoringBooking; order?: OrderDto }> {
  if (input.agenda.trim().length < 20) throw new AppError("agenda_required", "Tell the mentor what you want to cover (at least 20 characters).", 422);
  if (!input.acceptIntegrity) throw new AppError("integrity_required", "Please confirm that you understand mentors guide and review your work but do not write it.", 422);
  if (input.mentorId === userId) throw new AppError("own_booking", "You can't book a session with yourself.", 422);
  const start = new Date(input.start);
  if (Number.isNaN(start.getTime())) throw new AppError("slot_taken", "That time is no longer available. Pick another slot.", 409);
  const user = await userById(db, userId);
  const result = await db.transaction(async (tx) => {
    await tx.select({ id: t.users.id }).from(t.users).where(eq(t.users.id, userId)).for("update"); // one booking at a time per learner, for the credit count
    const m = await lockMentor(tx, input.mentorId);
    if (!(await slotIsFree(tx, m, start, input.durationMin, now))) throw new AppError("slot_taken", "That time is no longer available. Pick another slot.", 409);
    const plan = await memberPlan(tx, userId, now);
    const [used] = await tx.select({ n: sql<number>`count(*)::int` }).from(t.bookings).where(and(eq(t.bookings.userId, userId), eq(t.bookings.paidWith, "credit"), ne(t.bookings.status, "cancelled"), gte(t.bookings.createdAt, istMonthStart(now))));
    const creditsLeft = Math.max(0, (plan ? (MONTHLY_CREDITS[plan.code] ?? 0) : 0) - used.n);
    if (input.useCredit && !creditsLeft) throw new AppError("no_credit", "You have no included sessions left this month.", 422);
    const useCredit = input.useCredit && creditsLeft > 0;
    const fileIds = await storeUploads(tx, files, userId);
    const [b] = await tx.insert(t.bookings).values({
      mentorId: m.userId, userId, startsAt: start, durationMin: input.durationMin, agenda: input.agenda.trim(), attachments: files.map((f) => f.name), fileIds,
      pricePaise: useCredit ? 0 : priceFor(m, input.durationMin, plan?.discountPct ?? 0), paidWith: useCredit ? "credit" : "order", status: useCredit ? "booked" : "pending_payment", createdAt: now,
    }).returning();
    if (useCredit) {
      await queueEmail(tx, user.email, "Your mentoring session is booked", `It is on ${istText(start)}. You will get reminders 24 hours and 1 hour before. The meeting link is on your Mentoring page.`, "mentoring.booked", now);
      await notifyUser(tx, m.userId, "mentoring", "New mentoring booking", `${user.fullName}, ${istText(start)}`, "/studio/mentoring");
      return { booking: toBooking(b, m.meetingUrl) };
    }
    const order = await createOrder(tx, userId, { items: [{ type: "mentoring", id: b.id }], billing: await billingFor(tx, user) }, now);
    return { booking: toBooking(b, m.meetingUrl), order };
  });
  invalidatePublic(); // the mentor's free times
  return result;
}

/** Free until 24 hours before, refunded automatically with a credit note; later cancellations are not refunded (FR-SUP-16). */
export async function cancelBooking(db: Db, userId: string, bookingId: string, now = new Date()): Promise<{ refunded: boolean }> {
  const user = await userById(db, userId);
  const out = await db.transaction(async (tx) => {
    const [b] = await tx.select().from(t.bookings).where(and(eq(t.bookings.id, bookingId), eq(t.bookings.userId, userId))).for("update").limit(1);
    if (!b || (b.status !== "booked" && b.status !== "pending_payment")) throw new AppError("not_cancellable", "This booking can't be cancelled.", 409);
    if (b.startsAt <= now) throw new AppError("not_cancellable", "This session has already started.", 409);
    const inTime = b.startsAt.getTime() - now.getTime() >= CANCEL_FREE_HOURS * HOUR;
    await tx.update(t.bookings).set({ status: "cancelled", cancelledAt: now }).where(eq(t.bookings.id, bookingId));
    if (b.status === "pending_payment") {
      const pending = await tx.select({ id: t.orders.id }).from(t.orders).innerJoin(t.orderItems, eq(t.orderItems.orderId, t.orders.id)).where(and(eq(t.orders.status, "pending"), eq(t.orderItems.type, "mentoring"), eq(t.orderItems.refId, bookingId)));
      if (pending.length) await tx.update(t.orders).set({ status: "expired", failureReason: CANCELLED_BY_LEARNER }).where(inArray(t.orders.id, pending.map((p) => p.id)));
    }
    const refunded = b.status === "booked" && inTime && !!b.orderId && !!(await autoRefund(tx, b.orderId, `mentoring:${bookingId}`, "Cancelled more than 24 hours before the session.", now));
    const body = refunded ? "Your payment is being refunded." : b.paidWith === "credit" && inTime ? "Your monthly included session is available again." : b.status === "pending_payment" ? "It was not paid, so nothing was charged." : "It was within 24 hours of the start, so it is not refunded.";
    await queueEmail(tx, user.email, "Your mentoring session was cancelled", body, "mentoring.cancelled", now);
    if (b.status === "booked") await notifyUser(tx, b.mentorId, "mentoring", "Booking cancelled", `${user.fullName}, ${istText(b.startsAt)}`, "/studio/mentoring");
    return { refunded };
  });
  invalidatePublic();
  return out;
}

/** Twice per booking, until 24 hours before, to a free slot. */
export async function rescheduleBooking(db: Db, userId: string, bookingId: string, newStart: string, now = new Date()): Promise<void> {
  const start = new Date(newStart);
  const user = await userById(db, userId);
  await db.transaction(async (tx) => {
    const [peek] = await tx.select({ mentorId: t.bookings.mentorId }).from(t.bookings).where(and(eq(t.bookings.id, bookingId), eq(t.bookings.userId, userId))).limit(1);
    if (!peek) throw new AppError("not_reschedulable", "Only a confirmed upcoming booking can be rescheduled.", 409);
    const m = await lockMentor(tx, peek.mentorId);
    const [b] = await tx.select().from(t.bookings).where(eq(t.bookings.id, bookingId)).for("update").limit(1);
    if (b.status !== "booked" || b.startsAt <= now) throw new AppError("not_reschedulable", "Only a confirmed upcoming booking can be rescheduled.", 409);
    if (b.startsAt.getTime() - now.getTime() < CANCEL_FREE_HOURS * HOUR) throw new AppError("too_late", "Sessions can be rescheduled until 24 hours before they start.", 422);
    if (b.rescheduledCount >= MAX_RESCHEDULES) throw new AppError("limit", `A booking can be rescheduled ${MAX_RESCHEDULES} times.`, 422);
    if (Number.isNaN(start.getTime()) || !(await slotIsFree(tx, m, start, b.durationMin as 30 | 60, now, b.id))) throw new AppError("slot_taken", "That time is no longer available. Pick another slot.", 409);
    await tx.update(t.bookings).set({ startsAt: start, rescheduledCount: b.rescheduledCount + 1 }).where(eq(t.bookings.id, bookingId));
    await queueEmail(tx, user.email, "Your mentoring session was rescheduled", `New time: ${istText(start)}.`, "mentoring.rescheduled", now);
    await notifyUser(tx, b.mentorId, "mentoring", "Booking moved", `${user.fullName}: now ${istText(start)}`, "/studio/mentoring");
  });
  invalidatePublic();
}

/** The learner ticks off an action item the mentor wrote down (FR-SUP-17). */
export async function setActionItem(db: Db, userId: string, bookingId: string, itemId: string, done: boolean): Promise<void> {
  await db.transaction(async (tx) => {
    const [b] = await tx.select().from(t.bookings).where(and(eq(t.bookings.id, bookingId), eq(t.bookings.userId, userId))).for("update").limit(1);
    const items = (b?.actionItems ?? []) as MentoringBooking["actionItems"];
    if (!b || !items.some((i) => i.id === itemId)) throw new AppError("not_found", "Action item not found.", 404);
    await tx.update(t.bookings).set({ actionItems: items.map((i) => (i.id === itemId ? { ...i, done } : i)) }).where(eq(t.bookings.id, bookingId));
  });
}

export async function myBookings(db: Db, userId: string) {
  return withLinks(db, await db.select().from(t.bookings).where(eq(t.bookings.userId, userId)).orderBy(desc(t.bookings.startsAt)));
}

/** An attachment of a booking, for the learner, their mentor and session managers. */
export async function bookingFile(db: Db, viewer: Viewer, bookingId: string, index: number) {
  const [b] = await db.select().from(t.bookings).where(eq(t.bookings.id, bookingId)).limit(1);
  if (!b || (b.userId !== viewer.id && b.mentorId !== viewer.id && !viewer.permissions.has("session.manage"))) throw new AppError("not_found", "File not found.", 404);
  return downloadStored(db, b.fileIds[index] || undefined);
}

// ---- The mentor's side (FR-INS-16, FR-SUP-17) ----

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

/** The mentor's bookings with their learners' names, and their own profile with the meeting link. */
export async function mentorDesk(db: Db, mentorId: string) {
  const [m] = await db.select().from(t.mentors).where(eq(t.mentors.userId, mentorId)).limit(1);
  const rows = await db.select().from(t.bookings).where(and(eq(t.bookings.mentorId, mentorId), ne(t.bookings.status, "pending_payment"))).orderBy(desc(t.bookings.startsAt)).limit(300);
  const learnerIds = [...new Set(rows.map((b) => b.userId))];
  const users = learnerIds.length ? await db.select({ id: t.users.id, fullName: t.users.fullName }).from(t.users).where(inArray(t.users.id, learnerIds)) : [];
  return { mentor: m ? toMentor(m, true) : null, bookings: rows.map((b) => toBooking(b, m?.meetingUrl)), users };
}

export async function saveAvailability(db: Db, mentorId: string, patch: Pick<Mentor, "weekly" | "bufferMin" | "maxPerDay" | "price30Paise" | "price60Paise"> & { meetingUrl?: string }): Promise<void> {
  for (const w of patch.weekly) {
    if (!Number.isInteger(w.weekday) || w.weekday < 0 || w.weekday > 6 || !HHMM.test(w.start) || !HHMM.test(w.end) || w.start >= w.end) throw new AppError("hours", "Each availability window needs a start time before its end time.", 422);
  }
  const byDay = new Map<number, typeof patch.weekly>();
  for (const w of patch.weekly) byDay.set(w.weekday, [...(byDay.get(w.weekday) ?? []), w]);
  for (const list of byDay.values()) {
    const s = [...list].sort((a, b) => a.start.localeCompare(b.start));
    for (let i = 1; i < s.length; i++) if (s[i].start < s[i - 1].end) throw new AppError("overlap", "Two windows on the same day overlap.", 422);
  }
  if (!Number.isInteger(patch.bufferMin) || patch.bufferMin < 0 || patch.bufferMin > 60) throw new AppError("buffer", "The buffer must be between 0 and 60 minutes.", 422);
  if (!Number.isInteger(patch.maxPerDay) || patch.maxPerDay < 1 || patch.maxPerDay > 8) throw new AppError("max", "Sessions per day must be between 1 and 8.", 422);
  if (!Number.isInteger(patch.price30Paise) || !Number.isInteger(patch.price60Paise) || patch.price30Paise < 0 || patch.price60Paise < 0) throw new AppError("price", "Prices can't be negative.", 422);
  const urlProblem = checkMeetingUrl(patch.meetingUrl ?? "");
  if (urlProblem) throw new AppError("meeting_url", urlProblem, 422);
  const weekly = patch.weekly.map((w) => ({ weekday: w.weekday, start: w.start, end: w.end }));
  const saved = await db.update(t.mentors).set({ weekly, bufferMin: patch.bufferMin, maxPerDay: patch.maxPerDay, price30Paise: patch.price30Paise, price60Paise: patch.price60Paise, ...(patch.meetingUrl !== undefined ? { meetingUrl: patch.meetingUrl.trim() } : {}) })
    .where(eq(t.mentors.userId, mentorId)).returning({ id: t.mentors.userId });
  if (!saved.length) throw new AppError("not_mentor", "You are not set up as a mentor.", 403);
  invalidatePublic();
}

async function ownBooking(tx: Db, mentorId: string, bookingId: string, now: Date) {
  const [b] = await tx.select().from(t.bookings).where(and(eq(t.bookings.id, bookingId), eq(t.bookings.mentorId, mentorId))).for("update").limit(1);
  if (!b) throw new AppError("not_found", "Booking not found.", 404);
  if (b.startsAt > now) throw new AppError("not_yet", "You can do this once the session has started.", 409);
  return b;
}

/** Notes and action items after a session; the learner is told (FR-SUP-17). Can be edited later. */
export async function addSessionNotes(db: Db, mentorId: string, bookingId: string, input: { notes: string; actionItems: string[] }, now = new Date()): Promise<void> {
  const notes = input.notes.trim();
  if (notes.length < 10) throw new AppError("notes", "Write a short summary (10 characters or more).", 422);
  const items = input.actionItems.map((x) => x.trim()).filter(Boolean).slice(0, 20);
  await db.transaction(async (tx) => {
    const b = await ownBooking(tx, mentorId, bookingId, now);
    if (b.status !== "booked" && b.status !== "completed") throw new AppError("bad_state", "Notes can be added to sessions that took place.", 409);
    const old = (b.actionItems ?? []) as MentoringBooking["actionItems"];
    const actionItems = items.map((text, i) => ({ id: old.find((o) => o.text === text)?.id ?? `ai-${Date.now().toString(36)}-${i}`, text, done: old.find((o) => o.text === text)?.done ?? false }));
    await tx.update(t.bookings).set({ notes, actionItems, status: "completed" }).where(eq(t.bookings.id, bookingId));
    await notifyUser(tx, b.userId, "mentoring", "Your mentor added session notes", `${actionItems.length} action items`, "/mentoring");
  });
}

export async function markNoShow(db: Db, mentorId: string, bookingId: string, now = new Date()): Promise<void> {
  await db.transaction(async (tx) => {
    const b = await ownBooking(tx, mentorId, bookingId, now);
    if (b.status !== "booked") throw new AppError("bad_state", "Only a booked session can be marked as a no-show.", 409);
    await tx.update(t.bookings).set({ status: "no_show" }).where(eq(t.bookings.id, bookingId));
  });
}
