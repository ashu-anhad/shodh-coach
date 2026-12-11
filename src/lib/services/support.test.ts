import { beforeEach, describe, expect, it, vi } from "vitest";

import { mutate, resetDemo, store } from "../store";
import { login } from "./auth";
import { DOUBT_QUOTA, generalDoubtsThisMonth, planTier, postDoubt, rateDoubt, replyToDoubt, staffReplyDoubt } from "./doubts";
import { addSessionNotes, bookMentoring, CANCEL_FREE_HOURS, cancelBooking, creditsLeft, rescheduleBooking, slotsFor, priceFor } from "./mentoring";
import { payOrder } from "./orders";
import { submitSessionFeedback } from "./sessions";
import { closeTicket, createTicket, replyToTicket, staffReplyTicket } from "./tickets";

vi.mock("./base", async (importOriginal) => ({ ...(await importOriginal<typeof import("./base")>()), delay: async () => {} }));

const state = () => store.getState();
beforeEach(async () => {
  resetDemo();
  await login("priya@demo.shodhcoach.in", "Demo@12345");
});

describe("doubts", () => {
  it("is unlimited inside an owned course but needs access", async () => {
    await postDoubt({ courseId: "c01", text: "What does this term mean in practice?" });
    await expect(postDoubt({ courseId: "c12", text: "What does this term mean in practice?" })).rejects.toMatchObject({ code: "no_access" });
  });
  it("limits general questions per month by plan", async () => {
    const used = generalDoubtsThisMonth(state(), "u-priya", new Date());
    for (let i = used; i < DOUBT_QUOTA.none; i++) await postDoubt({ title: `General question ${i}`, text: "Something outside any course I own." });
    await expect(postDoubt({ title: "One more question", text: "Something outside any course I own." })).rejects.toMatchObject({ code: "quota_reached" });
    await postDoubt({ courseId: "c01", text: "Course questions still work after the quota." });
  });
  it("needs a title for general questions and checks attachments", async () => {
    await expect(postDoubt({ text: "A question with no title at all." })).rejects.toMatchObject({ code: "title_required" });
    await expect(postDoubt({ title: "Output help", text: "Here is my SPSS output.", files: [{ name: "run.exe", size: 100 }] })).rejects.toMatchObject({ code: "bad_file" });
    await expect(postDoubt({ title: "Output help", text: "Here is my SPSS output.", files: [{ name: "big.pdf", size: 11 * 1024 * 1024 }] })).rejects.toMatchObject({ code: "bad_file" });
    const d = await postDoubt({ title: "Output help", text: "Here is my SPSS output.", files: [{ name: "output.spv", size: 1000 }] });
    expect(d.attachments).toEqual(["output.spv"]);
  });
  it("moves through the statuses and records the rating", async () => {
    const d = await postDoubt({ courseId: "c01", text: "What does this term mean in practice?" });
    expect(d.status).toBe("open");
    await staffReplyDoubt(d.id, "u-ananya", "It means writing it down before you start.");
    expect(state().doubts.find((x) => x.id === d.id)?.status).toBe("answered");
    await rateDoubt(d.id, "not_helpful");
    expect(state().doubts.find((x) => x.id === d.id)?.status).toBe("reopened");
    await staffReplyDoubt(d.id, "u-ananya", "Here is an example.");
    await rateDoubt(d.id, "helpful");
    expect(state().doubts.find((x) => x.id === d.id)).toMatchObject({ status: "resolved", rating: "helpful" });
    await replyToDoubt(d.id, "One more thing, please.");
    expect(state().doubts.find((x) => x.id === d.id)?.status).toBe("reopened");
  });
  it("reports the plan tier", () => {
    const inSeedPeriod = new Date("2026-11-28T10:00:00.000Z"); // Rajesh's sample Pro month runs 5 Nov to 5 Dec 2026
    expect(planTier(state(), "u-priya", inSeedPeriod)).toBe("none");
    expect(planTier(state(), "u-rajesh", inSeedPeriod)).toBe("pro");
  });
});

describe("tickets", () => {
  it("opens with a number and priority, takes replies and closes", async () => {
    const t = await createTicket({ category: "payment", subject: "Charged twice", message: "My card was charged two times for one order." });
    expect(t).toMatchObject({ ticketNo: "TK-0008", priority: "high", status: "open" });
    await staffReplyTicket(t.id, "u-support", "We are checking with the bank.");
    expect(state().tickets.find((x) => x.id === t.id)?.status).toBe("pending");
    await replyToTicket(t.id, "Thank you.");
    expect(state().tickets.find((x) => x.id === t.id)?.status).toBe("open");
    await closeTicket(t.id);
    await replyToTicket(t.id, "Hello again");
    expect(state().tickets.find((x) => x.id === t.id)?.messages).toHaveLength(3);
  });
  it("validates the form", async () => {
    await expect(createTicket({ category: "other", subject: "Hi", message: "Long enough message here." })).rejects.toMatchObject({ code: "subject_required" });
  });
});

describe("mentoring", () => {
  const mentor = () => state().mentors.find((m) => m.userId === "u-ananya")!;
  const first = (dur: 30 | 60 = 30) => slotsFor(state(), mentor(), new Date(), dur)[0];
  // Slots open 12 hours ahead, but free cancellation and rescheduling need 24, so these tests use later slots.
  const afterCancelWindow = (s: { start: string }) => new Date(s.start).getTime() - Date.now() > (CANCEL_FREE_HOURS + 1) * 3600e3;
  const laterSlots = (exceptBooking?: string) => slotsFor(state(), mentor(), new Date(), 30, exceptBooking).filter(afterCancelWindow);
  const input = (start: string) => ({ mentorId: "u-ananya", start, durationMin: 30 as const, agenda: "Review my research question and the plan for next month.", acceptIntegrity: true, useCredit: false });

  it("books a slot through an order and confirms it on payment", async () => {
    const slot = first();
    const { booking, order } = await bookMentoring(input(slot.start));
    expect(booking.status).toBe("pending_payment");
    expect(order?.totalPaise).toBe(booking.pricePaise);
    expect(slotsFor(state(), mentor(), new Date(), 30).some((s) => s.start === slot.start)).toBe(false); // held while unpaid
    await payOrder(order!.id, "success");
    expect(state().bookings.find((b) => b.id === booking.id)?.status).toBe("booked");
  });
  it("needs the integrity confirmation, an agenda and a free slot", async () => {
    const slot = first();
    await expect(bookMentoring({ ...input(slot.start), acceptIntegrity: false })).rejects.toMatchObject({ code: "integrity_required" });
    await expect(bookMentoring({ ...input(slot.start), agenda: "short" })).rejects.toMatchObject({ code: "agenda_required" });
    await expect(bookMentoring({ ...input("2020-01-01T00:00:00.000Z") })).rejects.toMatchObject({ code: "slot_taken" });
  });
  it("applies the member discount and the Premium monthly credit", async () => {
    expect(priceFor(mentor(), 30, 20)).toBe(79920);
    mutate((d) => { d.subscriptions.push({ id: "s-prem", userId: "u-priya", planId: "p-premium", billing: "monthly", status: "active", startedAt: new Date().toISOString(), currentPeriodEnd: new Date(Date.now() + 20 * 86400e3).toISOString(), cancelAtPeriodEnd: false }); });
    expect(creditsLeft(state(), "u-priya", new Date())).toBe(1);
    const { booking, order } = await bookMentoring({ ...input(first().start), useCredit: true });
    expect(booking).toMatchObject({ status: "booked", paidWith: "credit", pricePaise: 0 });
    expect(order).toBeUndefined();
    expect(creditsLeft(state(), "u-priya", new Date())).toBe(0);
    await expect(bookMentoring({ ...input(first().start), useCredit: true })).rejects.toMatchObject({ code: "no_credit" });
  });
  it("refunds a cancellation made in time and not one made late", async () => {
    const { booking, order } = await bookMentoring(input(laterSlots()[0].start));
    await payOrder(order!.id, "success");
    expect(await cancelBooking(booking.id)).toEqual({ refunded: true });
    expect(state().orders.find((o) => o.id === order!.id)?.status).toBe("refunded");
    expect(state().refunds[0].creditNoteNo).toMatch(/^SC\/CN\//);

    const late = await bookMentoring(input(laterSlots()[0].start));
    await payOrder(late.order!.id, "success");
    mutate((d) => { d.bookings.find((b) => b.id === late.booking.id)!.startsAt = new Date(Date.now() + 3 * 3600e3).toISOString(); });
    expect(await cancelBooking(late.booking.id)).toEqual({ refunded: false });
    expect(state().orders.find((o) => o.id === late.order!.id)?.status).toBe("paid");
  });
  it("reschedules to a free slot, with a limit", async () => {
    const { booking, order } = await bookMentoring(input(laterSlots()[0].start));
    await payOrder(order!.id, "success");
    const other = laterSlots(booking.id).find((s) => s.start !== booking.startsAt)!;
    await rescheduleBooking(booking.id, other.start);
    expect(state().bookings.find((b) => b.id === booking.id)).toMatchObject({ startsAt: other.start, rescheduledCount: 1 });
    await rescheduleBooking(booking.id, booking.startsAt);
    await expect(rescheduleBooking(booking.id, other.start)).rejects.toMatchObject({ code: "limit" });
  });
  it("shows the mentor's notes and action items", async () => {
    await addSessionNotes("mb1", "Good progress.", ["Do this", "Do that"]);
    expect(state().bookings.find((b) => b.id === "mb1")?.actionItems).toHaveLength(2);
  });
});

describe("session feedback", () => {
  it("is for people who registered, once the session has ended", async () => {
    await expect(submitSessionFeedback({ sessionId: "s01", userId: "u-priya", rating: 5, comment: "Great" })).rejects.toMatchObject({ code: "not_ended" });
    await submitSessionFeedback({ sessionId: "s09", userId: "u-priya", rating: 5, comment: "Very clear." });
    await submitSessionFeedback({ sessionId: "s09", userId: "u-priya", rating: 4, comment: "Very clear, edited." });
    expect(state().sessionFeedback).toHaveLength(1);
    await expect(submitSessionFeedback({ sessionId: "s10", userId: "u-priya", rating: 5, comment: "" })).rejects.toMatchObject({ code: "not_registered" });
  });
});
