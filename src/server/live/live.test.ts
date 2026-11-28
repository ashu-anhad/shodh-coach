import { and, eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createSeedState } from "~/data/seed";
import { availableSlots } from "~/lib/slots";
import { createSession } from "../auth/sessions";
import { buildPublicSnapshot } from "../catalogue/snapshot";
import * as orders from "../commerce/orders";
import { type Db, setDatabase } from "../db/client";
import * as t from "../db/schema";
import { createTestDb } from "../db/testing";
import { handlers as jobHandlers } from "../jobs/handlers";
import { runJobs } from "../jobs/runner";
import { dbFileStore } from "../providers/files";
import { fixedClock, MockEmail, MockGoogle, MockMessages, MockPayments, MockVideo } from "../providers/mock";
import type { Providers } from "../providers/types";
import { seedDatabase } from "../seed";
import * as mentoring from "./mentoring";
import { dueReminder, sendReminders } from "./reminders";
import * as sessions from "./sessions";

let db: Db;
let close: () => Promise<void>;
const state = createSeedState();
const NOW = new Date("2026-11-28T10:00:00.000Z");
const HOUR = 3600e3;
const at = (hours: number) => new Date(NOW.getTime() + hours * HOUR);
const gw = new MockPayments();
const viewer = (id: string, ...permissions: string[]) => ({ id, permissions: new Set(permissions) });
const HOST = viewer("u-vikram", "session.manage_own");
const OTHER_HOST = viewer("u-meena", "session.manage_own");
const MANAGER = viewer("u-content", "session.manage");
const learners = ["l-a", "l-b", "l-c", "l-d", "l-e", "l-f"];
const baseSession = { title: "Writing the methods chapter", description: "A clinic.", type: "clinic" as const, durationMin: 60, access: "public" as const };

const emailsTo = async (to: string, subject?: string) =>
  db.select().from(t.jobs).where(sql`${t.jobs.kind} = 'email.send' and ${t.jobs.payload}->>'to' = ${to}${subject ? sql` and ${t.jobs.payload}->>'subject' like ${`%${subject}%`}` : sql``}`);
const sessionRow = async (id: string) => (await db.select().from(t.liveSessions).where(eq(t.liveSessions.id, id)))[0];
const regOf = async (sessionId: string, userId: string) => (await db.select().from(t.sessionRegistrations).where(and(eq(t.sessionRegistrations.sessionId, sessionId), eq(t.sessionRegistrations.userId, userId))))[0];

/** Pays an order through the mock gateway and the browser callback. */
async function pay(userId: string, orderId: string, when = NOW) {
  const { providerOrderId } = await orders.startPayment(db, gw, userId, orderId, when);
  const { payment, signature } = gw.pay(providerOrderId, "captured", { method: "upi" });
  return orders.confirmFromBrowser(db, gw, userId, orderId, { providerOrderId, providerPaymentId: payment.providerPaymentId, signature }, when);
}

async function freeSlot(mentorId: string, durationMin: 30 | 60, skip = 0, when = NOW) {
  const [m] = await db.select().from(t.mentors).where(eq(t.mentors.userId, mentorId));
  const slots = availableSlots({ weekly: m.weekly as never, bufferMin: m.bufferMin, maxPerDay: m.maxPerDay }, when, 14, durationMin, await mentoring.busyFor(db, mentorId, when));
  return slots[skip].start;
}
const agenda = "Please review my sampling plan and the survey draft.";

beforeAll(async () => {
  ({ db, close } = await createTestDb());
  await seedDatabase(db, state);
  setDatabase(db);
  await db.insert(t.users).values(learners.map((id) => ({ id, email: `${id}@example.in`, fullName: `Learner ${id}`, emailVerified: true, onboarded: true, policiesAccepted: true })));
  await db.insert(t.users).values({ id: "l-unverified", email: "l-unverified@example.in", fullName: "Not Verified" });
}, 120000);
afterAll(async () => { setDatabase(undefined); await close(); });

describe("live session registration (FR-LIVE-04, 05)", () => {
  it("registers a guest for a public session once, with a lead and a confirmation email", async () => {
    const before = (await sessionRow("s01")).registered;
    const reg = await sessions.register(db, null, "s01", { name: "Guest Scholar", email: "Guest@Example.in" }, NOW);
    expect(reg).toMatchObject({ status: "registered", email: "guest@example.in" });
    expect((await sessionRow("s01")).registered).toBe(before + 1);
    expect(await db.select().from(t.leads).where(eq(t.leads.email, "guest@example.in"))).toHaveLength(1);
    expect(await emailsTo("guest@example.in", "You're registered")).toHaveLength(1);
    await expect(sessions.register(db, null, "s01", { name: "Again", email: "guest@example.in" }, NOW)).rejects.toMatchObject({ code: "already_registered" });
    expect((await sessionRow("s01")).registered).toBe(before + 1);
  });

  it("applies who may register: login, course learners, paid tickets, ended and cancelled sessions", async () => {
    await expect(sessions.register(db, null, "s02", { name: "Guest", email: "g2@example.in" }, NOW)).rejects.toMatchObject({ status: 401 });
    expect(await sessions.register(db, "l-a", "s02", {}, NOW)).toMatchObject({ status: "registered", userId: "l-a" });
    await expect(sessions.register(db, "l-a", "s03", {}, NOW)).rejects.toMatchObject({ code: "not_eligible" });
    await expect(sessions.register(db, "l-a", "s04", {}, NOW)).rejects.toMatchObject({ code: "ticket_required" });
    await expect(sessions.register(db, "l-a", "s09", {}, NOW)).rejects.toMatchObject({ code: "ended" });
    await expect(sessions.register(db, null, "s01", { name: "", email: "x@example.in" }, NOW)).rejects.toMatchObject({ status: 422 });
  });

  it("a full session waitlists; a cancelled seat goes to the oldest waiting person", async () => {
    const id = await sessions.saveSession(db, HOST, null, { ...baseSession, startsAt: at(72).toISOString(), capacity: 1 }, NOW);
    expect((await sessions.register(db, "l-a", id, {}, NOW)).status).toBe("registered");
    expect((await sessions.register(db, "l-b", id, {}, new Date(NOW.getTime() + 1000))).status).toBe("waitlist");
    expect((await sessions.register(db, "l-c", id, {}, new Date(NOW.getTime() + 2000))).status).toBe("waitlist");
    await sessions.cancelRegistration(db, "l-a", (await regOf(id, "l-a")).id, NOW);
    expect((await regOf(id, "l-b")).status).toBe("registered");
    expect((await regOf(id, "l-c")).status).toBe("waitlist");
    expect((await sessionRow(id)).registered).toBe(1);
    expect(await emailsTo("l-b@example.in", "A seat opened up")).toHaveLength(1);
    // More seats: the waitlist moves up at once.
    await sessions.saveSession(db, HOST, id, { ...baseSession, startsAt: at(72).toISOString(), capacity: 3 }, NOW);
    expect((await regOf(id, "l-c")).status).toBe("registered");
    expect((await sessionRow(id)).registered).toBe(2);
    // A waitlisted person leaving frees no seat; cancelling twice is harmless.
    await sessions.cancelRegistration(db, "l-c", (await regOf(id, "l-c")).id, NOW);
    await sessions.cancelRegistration(db, "l-c", (await regOf(id, "l-c")).id, NOW);
    expect((await sessionRow(id)).registered).toBe(1);
    await expect(sessions.cancelRegistration(db, "l-d", (await regOf(id, "l-b")).id, NOW)).rejects.toMatchObject({ status: 404 });
  });

  it("join links reach only people with a seat, never the public data", async () => {
    const id = await sessions.saveSession(db, HOST, null, { ...baseSession, startsAt: at(48).toISOString(), capacity: 1, joinUrl: "https://meet.example.com/abc" }, NOW);
    await sessions.register(db, "l-d", id, {}, NOW);
    await sessions.register(db, "l-e", id, {}, NOW);
    expect((await sessions.mySessions(db, "l-d")).sessions.find((s) => s.id === id)?.joinUrl).toBe("https://meet.example.com/abc");
    expect((await sessions.mySessions(db, "l-e")).sessions.find((s) => s.id === id)?.joinUrl).toBe("");
    const snapshot = await buildPublicSnapshot(db);
    expect(snapshot.sessions.every((s) => s.joinUrl === "")).toBe(true);
    expect(JSON.stringify(snapshot)).not.toContain("meet.example.com");
  });
});

describe("hosts and session managers (FR-INS-12, FR-LIVE-13)", () => {
  it("only the host or a session manager can change a session; links must be https", async () => {
    const id = await sessions.saveSession(db, HOST, null, { ...baseSession, startsAt: at(96).toISOString() }, NOW);
    await expect(sessions.saveSession(db, OTHER_HOST, id, { ...baseSession, startsAt: at(96).toISOString() }, NOW)).rejects.toMatchObject({ status: 403 });
    await expect(sessions.cancelSession(db, OTHER_HOST, id, NOW)).rejects.toMatchObject({ status: 403 });
    await expect(sessions.saveSession(db, HOST, id, { ...baseSession, startsAt: at(96).toISOString(), joinUrl: "http://zoom.example/x" }, NOW)).rejects.toMatchObject({ code: "join_url" });
    await expect(sessions.saveSession(db, HOST, id, { ...baseSession, startsAt: at(96).toISOString(), hostIds: ["u-meena"] }, NOW)).rejects.toMatchObject({ status: 403 });
    await sessions.saveSession(db, MANAGER, id, { ...baseSession, title: "Methods clinic", startsAt: at(96).toISOString(), joinUrl: "https://zoom.example/x" }, NOW);
    expect(await sessionRow(id)).toMatchObject({ title: "Methods clinic", joinUrl: "https://zoom.example/x" });
    // Leaving the link out keeps it.
    await sessions.saveSession(db, HOST, id, { ...baseSession, startsAt: at(96).toISOString() }, NOW);
    expect((await sessionRow(id)).joinUrl).toBe("https://zoom.example/x");
    const studio = await sessions.studioSessions(db, OTHER_HOST);
    expect(studio.sessions.some((s) => s.id === id)).toBe(false);
  });

  it("a new time is emailed to everyone registered", async () => {
    const id = await sessions.saveSession(db, HOST, null, { ...baseSession, startsAt: at(100).toISOString() }, NOW);
    await sessions.register(db, "l-f", id, {}, NOW);
    await sessions.saveSession(db, HOST, id, { ...baseSession, startsAt: at(124).toISOString() }, NOW);
    expect(await emailsTo("l-f@example.in", "Time changed")).toHaveLength(1);
  });

  it("cancelling a paid session refunds every ticket in full, once", async () => {
    const order = await orders.createOrder(db, "l-b", { items: [{ type: "session", id: "s04" }], billing: { name: "L B", email: "l-b@example.in", stateCode: "27", address: "12 MG Road, Pune", acceptTerms: true } }, NOW);
    expect((await pay("l-b", order.id)).status).toBe("paid");
    const reg = await regOf("s04", "l-b");
    expect(reg.status).toBe("registered");
    await expect(sessions.cancelRegistration(db, "l-b", reg.id, NOW)).rejects.toMatchObject({ code: "paid_ticket" });
    await sessions.cancelSession(db, viewer("u-vikram", "session.manage_own"), "s04", NOW);
    const refunds = await db.select().from(t.refunds).where(eq(t.refunds.orderId, order.id));
    expect(refunds).toMatchObject([{ status: "approved", amountPaise: order.totalPaise }]);
    expect(refunds[0].creditNoteNo).toBeTruthy();
    expect((await sessionRow("s04")).status).toBe("cancelled");
    expect(await emailsTo("l-b@example.in", "Cancelled:")).toHaveLength(1);
    await expect(sessions.cancelSession(db, MANAGER, "s04", NOW)).rejects.toMatchObject({ code: "bad_state" });
    expect(await db.select().from(t.refunds).where(eq(t.refunds.orderId, order.id))).toHaveLength(1);
  });

  it("a ticket paid after its session was cancelled gives no seat and is flagged for a refund", async () => {
    const id = await sessions.saveSession(db, HOST, null, { ...baseSession, access: "paid", pricePaise: 49900, startsAt: at(80).toISOString() }, NOW);
    const order = await orders.createOrder(db, "l-c", { items: [{ type: "session", id }], billing: { name: "L C", email: "l-c@example.in", stateCode: "27", address: "12 MG Road, Pune", acceptTerms: true } }, NOW);
    const { providerOrderId } = await orders.startPayment(db, gw, "l-c", order.id, NOW);
    await sessions.cancelSession(db, HOST, id, NOW);
    expect((await orders.orderFor(db, order.id)).status).toBe("expired");
    const { payment, signature } = gw.pay(providerOrderId, "captured", { method: "upi" });
    await orders.confirmFromBrowser(db, gw, "l-c", order.id, { providerOrderId, providerPaymentId: payment.providerPaymentId, signature }, NOW);
    expect(await regOf(id, "l-c")).toBeUndefined();
    expect((await sessionRow(id)).registered).toBe(0);
    expect(await db.select().from(t.payments).where(and(eq(t.payments.orderId, order.id), eq(t.payments.status, "needs_refund")))).toHaveLength(1);
  });

  it("attendance, end of session and feedback", async () => {
    const id = await sessions.saveSession(db, HOST, null, { ...baseSession, startsAt: at(2).toISOString() }, NOW);
    await sessions.register(db, "l-a", id, {}, NOW);
    await expect(sessions.submitFeedback(db, "l-a", id, { rating: 5, comment: "Great" }, NOW)).rejects.toMatchObject({ code: "not_ended" });
    const reg = await regOf(id, "l-a");
    await expect(sessions.markAttendance(db, OTHER_HOST, reg.id, "attended")).rejects.toMatchObject({ status: 403 });
    await sessions.markAttendance(db, HOST, reg.id, "attended");
    await sessions.endSession(db, HOST, id, true);
    await sessions.submitFeedback(db, "l-a", id, { rating: 5, comment: "Great" }, NOW);
    await sessions.submitFeedback(db, "l-a", id, { rating: 4, comment: "Good" }, NOW);
    expect(await db.select().from(t.sessionFeedback).where(eq(t.sessionFeedback.sessionId, id))).toMatchObject([{ rating: 4, comment: "Good" }]);
    await expect(sessions.submitFeedback(db, "l-b", id, { rating: 5, comment: "" }, NOW)).rejects.toMatchObject({ status: 403 });
    expect((await sessions.studioSessions(db, HOST)).sessionFeedback.some((f) => f.sessionId === id)).toBe(true);
  });
});

describe("mentoring bookings (FR-SUP-14..17)", () => {
  it("an included session books at once; the second one this month is refused", async () => {
    const start = await freeSlot("u-kavita", 30);
    const { booking, order } = await mentoring.book(db, "u-premium", { mentorId: "u-kavita", start, durationMin: 30, agenda, acceptIntegrity: true, useCredit: true }, [], NOW);
    expect(order).toBeUndefined();
    expect(booking).toMatchObject({ status: "booked", paidWith: "credit", pricePaise: 0 });
    expect(booking.meetingUrl).toMatch(/^https:/);
    await expect(mentoring.book(db, "u-premium", { mentorId: "u-kavita", start: await freeSlot("u-kavita", 30), durationMin: 30, agenda, acceptIntegrity: true, useCredit: true }, [], NOW)).rejects.toMatchObject({ code: "no_credit" });
  });

  it("a paid booking holds the slot while unpaid; another learner cannot take it; paying confirms it", async () => {
    const start = await freeSlot("u-meena", 60);
    const { booking, order } = await mentoring.book(db, "l-a", { mentorId: "u-meena", start, durationMin: 60, agenda, acceptIntegrity: true, useCredit: false }, [], NOW);
    expect(booking).toMatchObject({ status: "pending_payment", meetingUrl: "" });
    const [m] = await db.select().from(t.mentors).where(eq(t.mentors.userId, "u-meena"));
    expect(order).toMatchObject({ status: "pending", totalPaise: m.price60Paise });
    await expect(mentoring.book(db, "l-b", { mentorId: "u-meena", start, durationMin: 60, agenda, acceptIntegrity: true, useCredit: false }, [], NOW)).rejects.toMatchObject({ code: "slot_taken" });
    expect((await buildPublicSnapshot(db, NOW)).mentorBusy).toEqual(expect.arrayContaining([{ mentorId: "u-meena", start, durationMin: 60 }]));
    expect((await pay("l-a", order!.id)).status).toBe("paid");
    const [b] = await db.select().from(t.bookings).where(eq(t.bookings.id, booking.id));
    expect(b).toMatchObject({ status: "booked", orderId: order!.id });
    // Cancelled more than 24 hours before: refunded with a credit note.
    expect(await mentoring.cancelBooking(db, "l-a", booking.id, NOW)).toEqual({ refunded: true });
    expect(await db.select().from(t.refunds).where(eq(t.refunds.orderId, order!.id))).toMatchObject([{ status: "approved" }]);
  });

  it("members get their plan discount; checks agenda, integrity, own slot and verified email", async () => {
    const start = await freeSlot("u-ananya", 30);
    const [m] = await db.select().from(t.mentors).where(eq(t.mentors.userId, "u-ananya"));
    const { order } = await mentoring.book(db, "u-rajesh", { mentorId: "u-ananya", start, durationMin: 30, agenda, acceptIntegrity: true, useCredit: false }, [], NOW);
    expect(order!.totalPaise).toBe(Math.round((m.price30Paise * 90) / 100));
    const other = await freeSlot("u-ananya", 30, 3);
    await expect(mentoring.book(db, "l-c", { mentorId: "u-ananya", start: other, durationMin: 30, agenda: "short", acceptIntegrity: true, useCredit: false }, [], NOW)).rejects.toMatchObject({ code: "agenda_required" });
    await expect(mentoring.book(db, "l-c", { mentorId: "u-ananya", start: other, durationMin: 30, agenda, acceptIntegrity: false, useCredit: false }, [], NOW)).rejects.toMatchObject({ code: "integrity_required" });
    await expect(mentoring.book(db, "u-ananya", { mentorId: "u-ananya", start: other, durationMin: 30, agenda, acceptIntegrity: true, useCredit: false }, [], NOW)).rejects.toMatchObject({ code: "own_booking" });
    await expect(mentoring.book(db, "l-unverified", { mentorId: "u-ananya", start: other, durationMin: 30, agenda, acceptIntegrity: true, useCredit: false }, [], NOW)).rejects.toMatchObject({ code: "email_unverified" });
    expect(await db.select().from(t.bookings).where(eq(t.bookings.userId, "l-unverified"))).toHaveLength(0); // nothing left behind
  });

  it("a learner who cancels an unpaid booking is not booked again by a late payment; it is flagged for a refund", async () => {
    const start = await freeSlot("u-vikram", 30);
    const { booking, order } = await mentoring.book(db, "l-d", { mentorId: "u-vikram", start, durationMin: 30, agenda, acceptIntegrity: true, useCredit: false }, [], NOW);
    const { providerOrderId } = await orders.startPayment(db, gw, "l-d", order!.id, NOW);
    expect(await mentoring.cancelBooking(db, "l-d", booking.id, NOW)).toEqual({ refunded: false });
    expect((await orders.orderFor(db, order!.id)).status).toBe("expired");
    const { payment, signature } = gw.pay(providerOrderId, "captured", { method: "upi" });
    await orders.confirmFromBrowser(db, gw, "l-d", order!.id, { providerOrderId, providerPaymentId: payment.providerPaymentId, signature }, NOW);
    expect((await db.select().from(t.bookings).where(eq(t.bookings.id, booking.id)))[0].status).toBe("cancelled");
    expect(await db.select().from(t.payments).where(and(eq(t.payments.orderId, order!.id), eq(t.payments.status, "needs_refund")))).toHaveLength(1);
  });

  it("a late payment does not take a slot someone else booked after the hold ran out", async () => {
    const start = await freeSlot("u-vikram", 60, 2);
    const first = await mentoring.book(db, "l-e", { mentorId: "u-vikram", start, durationMin: 60, agenda, acceptIntegrity: true, useCredit: false }, [], NOW);
    const { providerOrderId } = await orders.startPayment(db, gw, "l-e", first.order!.id, NOW);
    const later = at(1);
    await orders.sweepPendingOrders(db, new MockPayments(), later); // another gateway knows nothing: the hold just expires
    const second = await mentoring.book(db, "l-f", { mentorId: "u-vikram", start, durationMin: 60, agenda, acceptIntegrity: true, useCredit: false }, [], later);
    expect((await pay("l-f", second.order!.id, later)).status).toBe("paid");
    const { payment, signature } = gw.pay(providerOrderId, "captured", { method: "upi" });
    await orders.confirmFromBrowser(db, gw, "l-e", first.order!.id, { providerOrderId, providerPaymentId: payment.providerPaymentId, signature }, later);
    expect((await db.select().from(t.bookings).where(eq(t.bookings.id, first.booking.id)))[0].status).toBe("cancelled");
    expect((await db.select().from(t.bookings).where(eq(t.bookings.id, second.booking.id)))[0].status).toBe("booked");
  });

  it("a late payment does not take a slot another learner holds unpaid, whether or not the old hold was swept", async () => {
    for (const swept of [true, false]) {
      const start = await freeSlot("u-ananya", 60, swept ? 6 : 8);
      const first = await mentoring.book(db, "l-a", { mentorId: "u-ananya", start, durationMin: 60, agenda, acceptIntegrity: true, useCredit: false }, [], NOW);
      const { providerOrderId } = await orders.startPayment(db, gw, "l-a", first.order!.id, NOW);
      const later = new Date(NOW.getTime() + 40 * 60_000); // the first hold ran out
      if (swept) await orders.sweepPendingOrders(db, new MockPayments(), later);
      const second = await mentoring.book(db, "l-b", { mentorId: "u-ananya", start, durationMin: 60, agenda, acceptIntegrity: true, useCredit: false }, [], later);
      const { payment, signature } = gw.pay(providerOrderId, "captured", { method: "upi" });
      await orders.confirmFromBrowser(db, gw, "l-a", first.order!.id, { providerOrderId, providerPaymentId: payment.providerPaymentId, signature }, later);
      expect((await db.select().from(t.bookings).where(eq(t.bookings.id, first.booking.id)))[0].status).not.toBe("booked");
      expect(await db.select().from(t.payments).where(and(eq(t.payments.orderId, first.order!.id), eq(t.payments.status, "needs_refund")))).toHaveLength(1);
      expect((await pay("l-b", second.order!.id, later)).status).toBe("paid");
      expect((await db.select().from(t.bookings).where(eq(t.bookings.id, second.booking.id)))[0].status).toBe("booked");
    }
  });

  it("reschedules twice at most, until 24 hours before; the mentor adds notes after the session", async () => {
    const start = await freeSlot("u-kavita", 30, 1);
    const { booking } = await mentoring.book(db, "u-premium", { mentorId: "u-kavita", start, durationMin: 30, agenda, acceptIntegrity: true, useCredit: false }, [], NOW);
    await db.update(t.bookings).set({ status: "booked" }).where(eq(t.bookings.id, booking.id));
    for (let i = 0; i < 2; i++) await mentoring.rescheduleBooking(db, "u-premium", booking.id, await freeSlot("u-kavita", 30, 4 + i), NOW);
    await expect(mentoring.rescheduleBooking(db, "u-premium", booking.id, await freeSlot("u-kavita", 30, 7), NOW)).rejects.toMatchObject({ code: "limit" });
    const [b] = await db.select().from(t.bookings).where(eq(t.bookings.id, booking.id));
    await expect(mentoring.rescheduleBooking(db, "u-premium", booking.id, start, new Date(b.startsAt.getTime() - 2 * HOUR))).rejects.toMatchObject({ code: "too_late" });
    await expect(mentoring.addSessionNotes(db, "u-kavita", booking.id, { notes: "We covered the sampling plan.", actionItems: ["Pilot the survey"] }, NOW)).rejects.toMatchObject({ code: "not_yet" });
    await expect(mentoring.addSessionNotes(db, "u-meena", booking.id, { notes: "We covered the sampling plan.", actionItems: [] }, b.startsAt)).rejects.toMatchObject({ status: 404 });
    await mentoring.addSessionNotes(db, "u-kavita", booking.id, { notes: "We covered the sampling plan.", actionItems: ["Pilot the survey", "Email the ethics board"] }, b.startsAt);
    const [done] = await db.select().from(t.bookings).where(eq(t.bookings.id, booking.id));
    expect(done.status).toBe("completed");
    const item = (done.actionItems as { id: string }[])[0];
    await mentoring.setActionItem(db, "u-premium", booking.id, item.id, true);
    await expect(mentoring.setActionItem(db, "l-a", booking.id, item.id, true)).rejects.toMatchObject({ status: 404 });
    expect(((await db.select().from(t.bookings).where(eq(t.bookings.id, booking.id)))[0].actionItems as { done: boolean }[])[0].done).toBe(true);
  });

  it("attachments are stored and only the learner, their mentor and session managers can download them", async () => {
    const start = await freeSlot("u-meena", 30, 2);
    const file = { name: "survey.pdf", mime: "application/pdf", data: Buffer.from("%PDF-1.4 draft") };
    const { booking } = await mentoring.book(db, "l-b", { mentorId: "u-meena", start, durationMin: 30, agenda, acceptIntegrity: true, useCredit: false }, [file], NOW);
    expect(booking.attachments).toEqual(["survey.pdf"]);
    expect(booking.attachmentUrls).toEqual([`/api/mentoring/bookings/${booking.id}/files/0`]);
    expect((await mentoring.bookingFile(db, viewer("l-b"), booking.id, 0)).status).toBe(200);
    expect((await mentoring.bookingFile(db, viewer("u-meena"), booking.id, 0)).headers.get("content-disposition")).toContain("attachment");
    await expect(mentoring.bookingFile(db, viewer("l-a"), booking.id, 0)).rejects.toMatchObject({ status: 404 });
    await expect(mentoring.bookingFile(db, viewer("l-b"), booking.id, 1)).rejects.toMatchObject({ status: 404 });
  });

  it("availability checks hours, overlaps and the meeting link", async () => {
    const base = { weekly: [{ weekday: 1, start: "18:00", end: "20:00" }], bufferMin: 15, maxPerDay: 3, price30Paise: 99900, price60Paise: 179900 };
    await expect(mentoring.saveAvailability(db, "u-meena", { ...base, weekly: [...base.weekly, { weekday: 1, start: "19:00", end: "21:00" }] })).rejects.toMatchObject({ code: "overlap" });
    await expect(mentoring.saveAvailability(db, "u-meena", { ...base, meetingUrl: "javascript:alert(1)" })).rejects.toMatchObject({ code: "meeting_url" });
    await expect(mentoring.saveAvailability(db, "l-a", base)).rejects.toMatchObject({ code: "not_mentor" });
    await mentoring.saveAvailability(db, "u-meena", { ...base, meetingUrl: "https://meet.google.com/abc-defg-hij" });
    const desk = await mentoring.mentorDesk(db, "u-meena");
    expect(desk.mentor).toMatchObject({ meetingUrl: "https://meet.google.com/abc-defg-hij", weekly: base.weekly });
    expect(desk.bookings.every((b) => b.mentorId === "u-meena")).toBe(true);
    expect(JSON.stringify(await buildPublicSnapshot(db))).not.toContain("meet.google.com");
  });
});

describe("reminders (FR-LIVE-09, FR-SUP-15) fire once", () => {
  it("chooses the reminder by the time left and when the booking was made", () => {
    const start = at(30);
    expect(dueReminder(start, NOW, at(7))?.kind).toBe("24h");
    expect(dueReminder(start, NOW, at(29.5))?.kind).toBe("1h");
    expect(dueReminder(start, NOW, at(5))).toBeUndefined();
    expect(dueReminder(start, at(20), at(21))).toBeUndefined(); // booked 10 hours before: no 24-hour reminder
    expect(dueReminder(start, at(20), at(29.2))?.kind).toBe("1h");
  });

  it("sends each reminder once to registrants, learners and mentors, even when the runner is called twice at once", async () => {
    const t0 = new Date("2026-12-20T00:00:00.000Z");
    const startsAt = new Date(t0.getTime() + 20 * HOUR);
    const [s] = await db.insert(t.liveSessions).values({ slug: "reminder-test", title: "Reminder test", type: "webinar", startsAt, durationMin: 60, access: "public", registered: 2 }).returning();
    await db.insert(t.sessionRegistrations).values([
      { sessionId: s.id, userId: "l-a", name: "Learner l-a", email: "l-a@example.in", status: "registered", createdAt: new Date(t0.getTime() - 48 * HOUR) },
      { sessionId: s.id, name: "Late guest", email: "late@example.in", status: "registered", createdAt: new Date(t0.getTime() - 2 * HOUR) },
    ]);
    const [b] = await db.insert(t.bookings).values({ mentorId: "u-kavita", userId: "l-c", startsAt, durationMin: 30, agenda, pricePaise: 0, paidWith: "credit", status: "booked", createdAt: new Date(t0.getTime() - 72 * HOUR) }).returning();

    const clock = fixedClock(t0);
    const providers = { clock, email: new MockEmail(), messages: new MockMessages(), payments: gw, video: new MockVideo(), files: dbFileStore(db), google: new MockGoogle() } as Providers;
    await db.update(t.schedules).set({ enabled: false }); // only the reminder schedule runs here
    await db.update(t.schedules).set({ nextRunAt: t0, enabled: true }).where(eq(t.schedules.name, "session-reminders"));
    const reminders = () => db.select().from(t.jobs).where(sql`${t.jobs.kind} = 'email.send' and ${t.jobs.payload}->>'subject' like 'Reminder:%' and ${t.jobs.runAt} >= ${t0.toISOString()}::timestamptz`);
    const runs = await Promise.all([runJobs(db, jobHandlers, providers, 1000), runJobs(db, jobHandlers, providers, 1000), sendReminders(db, t0)]);
    expect(runs.slice(0, 2).every((r) => typeof r !== "number" && r.failed === 0)).toBe(true);
    expect(await sendReminders(db, t0)).toBe(0);
    const first = await reminders();
    expect(first.map((j) => (j.payload as { to: string }).to).sort()).toEqual(["kavita@demo.shodhcoach.in", "l-a@example.in", "l-c@example.in"].sort());
    expect(await db.select().from(t.notifications).where(and(eq(t.notifications.userId, "l-a"), eq(t.notifications.category, "live"), sql`${t.notifications.title} like 'Reminder:%'`))).toHaveLength(1);

    // One hour before: the second reminder, for everyone including the late guest, also once.
    const oneHourBefore = new Date(startsAt.getTime() - 50 * 60_000);
    expect(await sendReminders(db, oneHourBefore)).toBe(4);
    expect(await sendReminders(db, oneHourBefore)).toBe(0);
    // A rescheduled booking gets reminders for its new time.
    await db.update(t.bookings).set({ startsAt: new Date(startsAt.getTime() + 24 * HOUR) }).where(eq(t.bookings.id, b.id));
    expect(await sendReminders(db, new Date(startsAt.getTime() + 2 * HOUR))).toBe(2);
  });

  it("respects a learner who switched off live-session emails, keeping the in-app reminder", async () => {
    const startsAt = new Date("2026-12-25T12:00:00.000Z");
    await db.update(t.users).set({ notifPrefs: { live: { email: false, in_app: true, whatsapp: false, sms: false } } }).where(eq(t.users.id, "l-f"));
    const [s] = await db.insert(t.liveSessions).values({ slug: "prefs-test", title: "Prefs test", type: "webinar", startsAt, durationMin: 60, access: "public", registered: 1 }).returning();
    await db.insert(t.sessionRegistrations).values({ sessionId: s.id, userId: "l-f", name: "Learner l-f", email: "l-f@example.in", status: "registered", createdAt: new Date("2026-12-01") });
    expect(await sendReminders(db, new Date(startsAt.getTime() - 10 * HOUR))).toBe(1);
    expect(await emailsTo("l-f@example.in", "Reminder: Prefs test")).toHaveLength(0);
    expect(await db.select().from(t.notifications).where(and(eq(t.notifications.userId, "l-f"), sql`${t.notifications.title} like 'Reminder: Prefs test%'`))).toHaveLength(1);
  });
});

describe("over HTTP, through the route files", () => {
  const headersFor = (session?: { token: string; csrfToken: string }) => {
    const h: Record<string, string> = { host: "app.test", origin: "http://app.test", "x-forwarded-for": "10.9.9.9" };
    if (session) Object.assign(h, { cookie: `sc_session=${session.token}`, "x-csrf-token": session.csrfToken });
    return h;
  };

  it("a guest and a logged-in learner register; studio routes need the permission", async () => {
    const [register, studio] = await Promise.all([import("~/app/api/live/[id]/register/route"), import("~/app/api/studio/live/route")]);
    const guest = await register.POST(new Request("http://app.test/api/live/s05/register", { method: "POST", headers: { ...headersFor(), "content-type": "application/json" }, body: JSON.stringify({ name: "Web Guest", email: "webguest@example.in" }) }), { params: Promise.resolve({ id: "s05" }) });
    expect(guest.status).toBe(200);
    const session = await createSession(db, "l-e", {}, new Date());
    const mine = await register.POST(new Request("http://app.test/api/live/s05/register", { method: "POST", headers: { ...headersFor(session), "content-type": "application/json" }, body: "{}" }), { params: Promise.resolve({ id: "s05" }) });
    expect((await mine.json()).registration).toMatchObject({ userId: "l-e", email: "l-e@example.in" });
    const noCsrf = await register.POST(new Request("http://app.test/api/live/s01/register", { method: "POST", headers: { ...headersFor(session), "x-csrf-token": "wrong", "content-type": "application/json" }, body: "{}" }), { params: Promise.resolve({ id: "s01" }) });
    expect(noCsrf.status).toBe(403);
    expect((await studio.GET(new Request("http://app.test/api/studio/live", { headers: headersFor(session) }))).status).toBe(403);
    const host = await createSession(db, "u-vikram", {}, new Date());
    const list = await (await studio.GET(new Request("http://app.test/api/studio/live", { headers: headersFor(host) }))).json();
    expect(list.sessions.length).toBeGreaterThan(0);
    expect(list.sessions.every((s: { hostIds: string[] }) => s.hostIds.includes("u-vikram"))).toBe(true);
  });

  it("books mentoring with an attachment as a form, and the mentor downloads it", async () => {
    const [bookRoute, fileRoute] = await Promise.all([import("~/app/api/mentoring/bookings/route"), import("~/app/api/mentoring/bookings/[id]/files/[n]/route")]);
    const session = await createSession(db, "l-c", {}, new Date());
    const start = await freeSlot("u-ananya", 60, 5, new Date());
    const form = new FormData();
    form.set("data", JSON.stringify({ mentorId: "u-ananya", start, durationMin: 60, agenda, acceptIntegrity: true, useCredit: false }));
    form.append("files", new File(["a,b\n1,2\n"], "data.csv", { type: "text/csv" }));
    const res = await bookRoute.POST(new Request("http://app.test/api/mentoring/bookings", { method: "POST", headers: headersFor(session), body: form }));
    expect(res.status).toBe(200);
    const { booking, order } = await res.json();
    expect(order.status).toBe("pending");
    const mentor = await createSession(db, "u-ananya", {}, new Date());
    const dl = await fileRoute.GET(new Request(`http://app.test${booking.attachmentUrls[0]}`, { headers: headersFor(mentor) }), { params: Promise.resolve({ id: booking.id, n: "0" }) });
    expect(dl.status).toBe(200);
    expect(await dl.text()).toBe("a,b\n1,2\n");
    const bad = new FormData();
    bad.set("data", JSON.stringify({ mentorId: "u-ananya", start, durationMin: 60, agenda, acceptIntegrity: true, useCredit: false }));
    bad.append("files", new File(["MZ"], "run.exe"));
    expect((await bookRoute.POST(new Request("http://app.test/api/mentoring/bookings", { method: "POST", headers: headersFor(session), body: bad }))).status).toBe(422);
  });
});
