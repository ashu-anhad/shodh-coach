import { api, apiForm, loadMentorDesk, loadMine, loadPublic, loadSupport } from "../api/client";
import { API_MODE } from "../api/mode";
import { type Slot, availableSlots } from "../slots";
import { membershipOf } from "../selectors";
import { mutate, store } from "../store";
import { BOOKING_DAYS_AHEAD, CANCEL_FREE_HOURS, checkFiles, holdsSlot, istMonth, MAX_RESCHEDULES, MONTHLY_CREDITS, priceFor, type UploadedFile } from "../support";
import type { AppState, Mentor, MentoringBooking, Order, User } from "../types";
import { AppError, delay, nowIso, uid } from "./base";
import { attachmentForm } from "./doubts";
import { createOrder } from "./orders";
import { autoRefundInDraft } from "./refunds";

export { BOOKING_DAYS_AHEAD, CANCEL_FREE_HOURS, HOLD_MINUTES, MAX_RESCHEDULES, MONTHLY_CREDITS, priceFor } from "../support";

function me(): User {
  const s = store.getState();
  const user = s.users.find((u) => u.id === s.sessionUserId);
  if (!user) throw new AppError("unauthenticated", "Log in to continue.", 401);
  return user;
}

const live = (b: MentoringBooking) => b.status === "booked" || b.status === "pending_payment";

/**
 * Times already taken for a mentor, including bookings still waiting for payment. In API mode the store holds only my own
 * bookings, so the server's list of booked times (no names) is used instead.
 */
export const bookedSlots = (state: AppState, mentorId: string, exceptId?: string) =>
  API_MODE
    ? (state.mentorBusy ?? []).filter((b) => b.mentorId === mentorId)
    : state.bookings.filter((b) => b.mentorId === mentorId && holdsSlot(b) && b.id !== exceptId).map((b) => ({ start: b.startsAt, durationMin: b.durationMin }));

/** Plan benefit on mentoring: Pro 10%, Premium 20% (the plan's discount). */
export function memberDiscountPct(state: AppState, userId: string, now: Date): number {
  const sub = membershipOf(state.subscriptions, userId, now);
  return state.plans.find((p) => p.id === sub?.planId)?.discountPct ?? 0;
}

/** Included sessions left this month on the member's plan (Premium has one a month). */
export function creditsLeft(state: AppState, userId: string, now: Date): number {
  const sub = membershipOf(state.subscriptions, userId, now);
  const code = state.plans.find((p) => p.id === sub?.planId)?.code;
  const total = code ? (MONTHLY_CREDITS[code] ?? 0) : 0;
  const used = state.bookings.filter((b) => b.userId === userId && b.paidWith === "credit" && b.status !== "cancelled" && istMonth(b.createdAt) === istMonth(now)).length;
  return Math.max(0, total - used);
}

export function slotsFor(state: AppState, mentor: Mentor, now: Date, durationMin: 30 | 60, exceptId?: string): Slot[] {
  return availableSlots(mentor, now, BOOKING_DAYS_AHEAD, durationMin, bookedSlots(state, mentor.userId, exceptId));
}

export interface NewBooking {
  mentorId: string;
  start: string;
  durationMin: 30 | 60;
  agenda: string;
  files?: UploadedFile[];
  acceptIntegrity: boolean;
  useCredit: boolean;
}

/**
 * Books a slot (FR-SUP-14). With a credit it is booked at once; otherwise a booking waits for payment as an order
 * and is confirmed when that order is paid. The caller then opens the payment window for the returned order.
 */
export async function bookMentoring(input: NewBooking): Promise<{ booking: MentoringBooking; order?: Order }> {
  if (API_MODE) {
    const fileProblem = checkFiles(input.files ?? []);
    if (fileProblem) throw new AppError("bad_file", fileProblem, 422);
    const { files, ...data } = input;
    const r = await apiForm<{ booking: MentoringBooking; order?: Order }>("/api/mentoring/bookings", attachmentForm(data, files));
    await Promise.all([loadMine(), loadPublic({ silent: true })]);
    return r;
  }
  await delay(300);
  const user = me();
  const state = store.getState();
  const now = new Date();
  const mentor = state.mentors.find((m) => m.userId === input.mentorId);
  if (!mentor) throw new AppError("not_found", "Mentor not found.", 404);
  if (input.agenda.trim().length < 20) throw new AppError("agenda_required", "Tell the mentor what you want to cover (at least 20 characters).", 422);
  if (!input.acceptIntegrity) throw new AppError("integrity_required", "Please confirm that you understand mentors guide and review your work but do not write it.", 422);
  const fileProblem = checkFiles(input.files ?? []);
  if (fileProblem) throw new AppError("bad_file", fileProblem, 422);
  if (!slotsFor(state, mentor, now, input.durationMin).some((s) => s.start === input.start)) throw new AppError("slot_taken", "That time is no longer available. Pick another slot.", 409);
  const useCredit = input.useCredit && creditsLeft(state, user.id, now) > 0;
  if (input.useCredit && !useCredit) throw new AppError("no_credit", "You have no included sessions left this month.", 422);

  const id = uid("mb");
  const booking: MentoringBooking = {
    id, mentorId: mentor.userId, userId: user.id, startsAt: input.start, durationMin: input.durationMin, agenda: input.agenda.trim(), attachments: (input.files ?? []).map((f) => f.name),
    pricePaise: useCredit ? 0 : priceFor(mentor, input.durationMin, memberDiscountPct(state, user.id, now)), paidWith: useCredit ? "credit" : "order", status: useCredit ? "booked" : "pending_payment",
    meetingUrl: `https://meet.example.com/shodhcoach-mentor-${id}`, actionItems: [], rescheduledCount: 0, createdAt: nowIso(),
  };
  mutate((d) => {
    d.bookings.unshift(booking);
    if (useCredit) d.mailbox.unshift({ id: uid("m"), to: user.email, createdAt: nowIso(), subject: "Your mentoring session is booked", body: "You will get reminders 24 hours and 1 hour before. The meeting link is on your Mentoring page.", link: "/mentoring" });
  });
  if (useCredit) return { booking };

  const last = state.orders.filter((o) => o.userId === user.id).at(-1)?.billing;
  try {
    const order = await createOrder({
      items: [{ type: "mentoring", id }],
      billing: { name: last?.name ?? user.fullName, email: last?.email ?? user.email, stateCode: last?.stateCode ?? "27", address: last?.address ?? user.profile?.institution ?? "Address not provided", gstin: last?.gstin, acceptTerms: true },
    });
    return { booking: store.getState().bookings.find((b) => b.id === id)!, order };
  } catch (e) {
    mutate((d) => {
      d.bookings = d.bookings.filter((b) => b.id !== id);
    });
    throw e;
  }
}

const hoursUntil = (iso: string, now: Date) => (new Date(iso).getTime() - now.getTime()) / 3600e3;

/** Free up to 24 hours before; later cancellations are not refunded (FR-SUP-16). */
export async function cancelBooking(bookingId: string): Promise<{ refunded: boolean }> {
  if (API_MODE) {
    const r = await api<{ refunded: boolean }>("POST", `/api/mentoring/bookings/${bookingId}/cancel`);
    await Promise.all([loadMine(), loadPublic({ silent: true })]);
    return r;
  }
  await delay(250);
  const user = me();
  const now = new Date();
  const b = store.getState().bookings.find((x) => x.id === bookingId && x.userId === user.id);
  if (!b || !live(b)) throw new AppError("not_cancellable", "This booking can't be cancelled.", 409);
  const inTime = hoursUntil(b.startsAt, now) >= CANCEL_FREE_HOURS;
  let refunded = false;
  mutate((d) => {
    const x = d.bookings.find((y) => y.id === bookingId)!;
    x.status = "cancelled";
    x.cancelledAt = nowIso();
    const order = x.orderId ? d.orders.find((o) => o.id === x.orderId) : undefined;
    if (inTime && order) refunded = !!autoRefundInDraft(d, order, `mentoring:${x.id}`, "Cancelled more than 24 hours before the session.");
    d.mailbox.unshift({ id: uid("m"), to: user.email, createdAt: nowIso(), subject: "Your mentoring session was cancelled", body: refunded ? "Your payment is being refunded." : inTime ? "Your monthly included session is available again." : "It was within 24 hours of the start, so it is not refunded.", link: "/mentoring" });
  });
  return { refunded };
}

export async function rescheduleBooking(bookingId: string, newStart: string): Promise<void> {
  if (API_MODE) return void (await api("POST", `/api/mentoring/bookings/${bookingId}/reschedule`, { start: newStart }), await Promise.all([loadSupport(), loadPublic({ silent: true })]));
  await delay(250);
  const user = me();
  const state = store.getState();
  const now = new Date();
  const b = state.bookings.find((x) => x.id === bookingId && x.userId === user.id);
  if (!b || b.status !== "booked") throw new AppError("not_reschedulable", "Only a confirmed upcoming booking can be rescheduled.", 409);
  if (hoursUntil(b.startsAt, now) < CANCEL_FREE_HOURS) throw new AppError("too_late", "Sessions can be rescheduled until 24 hours before they start.", 422);
  if (b.rescheduledCount >= MAX_RESCHEDULES) throw new AppError("limit", `A booking can be rescheduled ${MAX_RESCHEDULES} times.`, 422);
  const mentor = state.mentors.find((m) => m.userId === b.mentorId)!;
  if (!slotsFor(state, mentor, now, b.durationMin, b.id).some((s) => s.start === newStart)) throw new AppError("slot_taken", "That time is no longer available. Pick another slot.", 409);
  mutate((d) => {
    const x = d.bookings.find((y) => y.id === bookingId)!;
    x.startsAt = newStart;
    x.rescheduledCount += 1;
    d.mailbox.unshift({ id: uid("m"), to: user.email, createdAt: nowIso(), subject: "Your mentoring session was rescheduled", body: `New time: ${new Date(newStart).toUTCString()}.`, link: "/mentoring" });
  });
}

/** The learner ticks off action items the mentor wrote down (FR-SUP-17). */
export function toggleActionItem(bookingId: string, itemId: string) {
  let done = false;
  mutate((d) => {
    const item = d.bookings.find((b) => b.id === bookingId && b.userId === d.sessionUserId)?.actionItems.find((i) => i.id === itemId);
    if (item) done = item.done = !item.done;
  });
  if (API_MODE) void api("PUT", `/api/mentoring/bookings/${bookingId}/action-items/${itemId}`, { done }).then(() => loadSupport(), () => loadSupport()).catch(() => undefined);
}

/** The mentor's notes after a session (FR-SUP-17), from the studio. */
export async function addSessionNotes(bookingId: string, notes: string, actionItems: string[]): Promise<void> {
  if (API_MODE) return void (await api("POST", `/api/studio/bookings/${bookingId}/notes`, { notes, actionItems }), await loadMentorDesk());
  await delay(200);
  mutate((d) => {
    const b = d.bookings.find((x) => x.id === bookingId);
    if (!b) return;
    b.notes = notes.trim();
    b.actionItems = actionItems.filter(Boolean).map((text) => ({ id: uid("ai"), text, done: false }));
    b.status = "completed";
    d.notifications.unshift({ id: uid("n"), userId: b.userId, category: "mentoring", title: "Your mentor added session notes", body: `${b.actionItems.length} action items`, href: "/mentoring", createdAt: nowIso(), read: false });
  });
}
