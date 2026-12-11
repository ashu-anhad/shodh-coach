import { and, asc, eq, gt, inArray, isNull, ne, or, sql } from "drizzle-orm";

import { AppError } from "~/lib/errors";
import { slugify } from "~/lib/studio";
import { checkMeetingUrl } from "~/lib/support";
import { isYouTubeId } from "~/lib/youtube";
import type { LiveSession, SessionFeedback, SessionRegistration, SessionType } from "~/lib/types";
import { recordAudit } from "../audit";
import { invalidatePublic } from "../catalogue/cache";
import { autoRefund } from "../commerce/refunds";
import type { Db } from "../db/client";
import * as t from "../db/schema";
import { istText, notifyUser, queueEmail, userById } from "../messages";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
type SessionRow = typeof t.liveSessions.$inferSelect;
type RegRow = typeof t.sessionRegistrations.$inferSelect;
export interface Viewer { id: string; permissions: Set<string> }

// ---- Rows to browser shapes ----

/**
 * `withJoin` only for people who may attend or run it: the join link is never public. `staff` (hosts and session managers)
 * also get the YouTube id; everyone else only learns that there is a stream.
 */
export const toSession = (s: SessionRow, withJoin = false, staff = false): LiveSession => ({
  id: s.id, slug: s.slug, title: s.title, description: s.description, type: s.type as SessionType, startsAt: s.startsAt.toISOString(), durationMin: s.durationMin, hostIds: s.hostIds,
  capacity: s.capacity ?? undefined, registered: s.registered, access: s.access, courseId: s.courseId ?? undefined, stageId: s.stageId ?? undefined, pricePaise: s.pricePaise ?? undefined,
  joinUrl: withJoin ? s.joinUrl : "", status: s.status as LiveSession["status"], recordingAvailable: s.recordingAvailable || undefined, materials: s.materials as LiveSession["materials"],
  hasStream: s.youtubeId ? true : undefined, ...(staff && s.youtubeId ? { youtubeId: s.youtubeId } : {}),
});
export const toRegistration = (r: RegRow): SessionRegistration => ({ id: r.id, sessionId: r.sessionId, userId: r.userId ?? undefined, name: r.name, email: r.email, status: r.status as SessionRegistration["status"], createdAt: r.createdAt.toISOString() });
const toFeedback = (f: typeof t.sessionFeedback.$inferSelect): SessionFeedback => ({ id: f.id, sessionId: f.sessionId, userId: f.userId, rating: f.rating, comment: f.comment, createdAt: f.createdAt.toISOString() });

const endOf = (s: SessionRow) => new Date(s.startsAt.getTime() + s.durationMin * 60_000);
const isOver = (s: SessionRow, now: Date) => s.status === "ended" || endOf(s) <= now;

async function lockSession(tx: Db, sessionId: string) {
  const [s] = await tx.select().from(t.liveSessions).where(eq(t.liveSessions.id, sessionId)).for("update").limit(1);
  if (!s) throw new AppError("not_found", "Session not found.", 404);
  return s;
}

/**
 * Gives free seats to the waitlist, oldest first (FR-LIVE-05). Runs inside a transaction holding the session row lock, so two
 * cancellations at once cannot both hand out the same seat. `s.registered` must be the current seat count.
 */
async function fillSeats(tx: Db, s: SessionRow, now: Date) {
  let registered = s.registered;
  const waiting = await tx.select().from(t.sessionRegistrations).where(and(eq(t.sessionRegistrations.sessionId, s.id), eq(t.sessionRegistrations.status, "waitlist"))).orderBy(asc(t.sessionRegistrations.createdAt));
  for (const w of waiting) {
    if (s.capacity && registered >= s.capacity) break;
    await tx.update(t.sessionRegistrations).set({ status: "registered" }).where(eq(t.sessionRegistrations.id, w.id));
    registered++;
    await queueEmail(tx, w.email, "live.waitlist_promoted", { name: w.name, session: s.title, time: istText(s.startsAt) }, now);
    if (w.userId) await notifyUser(tx, w.userId, "live", "You have a seat", s.title, `/live/${s.slug}`);
  }
  if (registered !== s.registered) await tx.update(t.liveSessions).set({ registered }).where(eq(t.liveSessions.id, s.id));
}

const liveEnrolment = (userId: string, courseId: string, now: Date) =>
  and(eq(t.enrolments.userId, userId), eq(t.enrolments.courseId, courseId), eq(t.enrolments.status, "active"), or(isNull(t.enrolments.expiresAt), gt(t.enrolments.expiresAt, now)));

// ---- What a visitor or learner does ----

/**
 * Registers a visitor or a logged-in learner (FR-LIVE-04, 05). Who may register depends on the session: everyone, logged-in
 * users, learners of a course. Paid tickets are bought through checkout instead. A full session puts people on the waitlist.
 */
export async function register(db: Db, userId: string | null, sessionId: string, input: { name?: string; email?: string }, now = new Date()): Promise<SessionRegistration> {
  const user = userId ? await userById(db, userId) : undefined;
  const name = (user?.fullName ?? input.name ?? "").trim();
  const email = (user?.email ?? input.email ?? "").trim().toLowerCase();
  if (!name || name.length > 120) throw new AppError("name_required", "Enter your name.", 422);
  if (!EMAIL.test(email) || email.length > 200) throw new AppError("invalid_email", "Enter a valid email address.", 422);
  const reg = await db.transaction(async (tx) => {
    const s = await lockSession(tx, sessionId);
    if (s.status === "cancelled") throw new AppError("cancelled", "This session was cancelled.", 409);
    if (isOver(s, now)) throw new AppError("ended", "This session has ended.", 409);
    if (s.access !== "public" && !user) throw new AppError("login_required", "Log in to register for this session.", 401);
    if (s.access === "paid") throw new AppError("ticket_required", "This session needs a ticket. Buy one to register.", 403);
    if (s.access === "course" && !(s.courseId && (await tx.select({ id: t.enrolments.id }).from(t.enrolments).where(liveEnrolment(user!.id, s.courseId, now)).limit(1)).length)) {
      throw new AppError("not_eligible", "This session is for learners of its course.", 403);
    }
    const full = !!s.capacity && s.registered >= s.capacity;
    const [row] = await tx.insert(t.sessionRegistrations).values({ sessionId, userId: user?.id ?? null, name, email, status: full ? "waitlist" : "registered", createdAt: now }).onConflictDoNothing().returning();
    if (!row) throw new AppError("already_registered", "You are already registered for this session.", 409);
    if (!full) await tx.update(t.liveSessions).set({ registered: sql`${t.liveSessions.registered} + 1` }).where(eq(t.liveSessions.id, sessionId));
    if (!user) await tx.insert(t.leads).values({ type: "webinar", name, email, createdAt: now });
    await queueEmail(tx, email, full ? "live.waitlisted" : "live.registered", { name, session: s.title, time: istText(s.startsAt) }, now);
    return row;
  });
  invalidatePublic(); // seat count
  return toRegistration(reg);
}

/** Cancels the learner's own registration; a freed seat goes to the waitlist. A paid ticket is cancelled by asking for a refund. */
export async function cancelRegistration(db: Db, userId: string, registrationId: string, now = new Date()): Promise<void> {
  await db.transaction(async (tx) => {
    const [r] = await tx.select({ sessionId: t.sessionRegistrations.sessionId }).from(t.sessionRegistrations).where(and(eq(t.sessionRegistrations.id, registrationId), eq(t.sessionRegistrations.userId, userId))).limit(1);
    if (!r) throw new AppError("not_found", "Registration not found.", 404);
    const s = await lockSession(tx, r.sessionId);
    const [reg] = await tx.select().from(t.sessionRegistrations).where(eq(t.sessionRegistrations.id, registrationId)).limit(1); // read again under the lock
    if (reg.status === "cancelled") return;
    if ((reg.status !== "registered" && reg.status !== "waitlist") || isOver(s, now)) throw new AppError("ended", "This session has already taken place.", 409);
    if (s.access === "paid" && reg.status === "registered") throw new AppError("paid_ticket", "To cancel a paid ticket, request a refund from your order.", 409);
    await tx.update(t.sessionRegistrations).set({ status: "cancelled" }).where(eq(t.sessionRegistrations.id, registrationId));
    if (reg.status !== "registered") return;
    const freed = { ...s, registered: Math.max(0, s.registered - 1) };
    await tx.update(t.liveSessions).set({ registered: freed.registered }).where(eq(t.liveSessions.id, s.id));
    await fillSeats(tx, freed, now);
  });
  invalidatePublic();
}

/** A rating and comment after the session, once per learner and editable (FR-LIVE-17). */
export async function submitFeedback(db: Db, userId: string, sessionId: string, input: { rating: number; comment: string }, now = new Date()): Promise<void> {
  const [s] = await db.select().from(t.liveSessions).where(eq(t.liveSessions.id, sessionId)).limit(1);
  if (!s) throw new AppError("not_found", "Session not found.", 404);
  if (s.status === "cancelled" || !isOver(s, now)) throw new AppError("not_ended", "You can give feedback once the session has ended.", 409);
  const took = await db.select({ id: t.sessionRegistrations.id }).from(t.sessionRegistrations).where(and(eq(t.sessionRegistrations.sessionId, sessionId), eq(t.sessionRegistrations.userId, userId), inArray(t.sessionRegistrations.status, ["registered", "attended"]))).limit(1);
  if (!took.length) throw new AppError("not_registered", "Only people who registered can give feedback.", 403);
  if (!(Number.isInteger(input.rating) && input.rating >= 1 && input.rating <= 5)) throw new AppError("rating_required", "Choose a star rating.", 422);
  const comment = input.comment.trim();
  await db.insert(t.sessionFeedback).values({ sessionId, userId, rating: input.rating, comment, createdAt: now })
    .onConflictDoUpdate({ target: [t.sessionFeedback.sessionId, t.sessionFeedback.userId], set: { rating: input.rating, comment } });
}

/** The learner's registrations and feedback, and their sessions with the join link where they hold a seat. */
export async function mySessions(db: Db, userId: string) {
  const regs = await db.select().from(t.sessionRegistrations).where(eq(t.sessionRegistrations.userId, userId)).orderBy(asc(t.sessionRegistrations.createdAt));
  const seated = new Set(regs.filter((r) => r.status === "registered" || r.status === "attended").map((r) => r.sessionId));
  const ids = [...new Set(regs.map((r) => r.sessionId))];
  const [sessions, feedback] = await Promise.all([
    ids.length ? db.select().from(t.liveSessions).where(inArray(t.liveSessions.id, ids)) : Promise.resolve([]),
    db.select().from(t.sessionFeedback).where(eq(t.sessionFeedback.userId, userId)),
  ]);
  return {
    registrations: regs.map(toRegistration),
    sessionFeedback: feedback.map(toFeedback),
    sessions: sessions.map((s) => toSession(s, seated.has(s.id) && s.status !== "cancelled")),
  };
}

// ---- Hosts and staff (FR-INS-12, FR-LIVE-13) ----

const managesAll = (v: Viewer) => v.permissions.has("session.manage");

export async function manageable(db: Db, viewer: Viewer, sessionId: string, lock = false) {
  const q = db.select().from(t.liveSessions).where(eq(t.liveSessions.id, sessionId));
  const [s] = lock ? await q.for("update").limit(1) : await q.limit(1);
  if (!s) throw new AppError("not_found", "Session not found.", 404);
  if (!managesAll(viewer) && !s.hostIds.includes(viewer.id)) throw new AppError("forbidden", "You can only manage your own sessions.", 403);
  return s;
}

export interface SessionInput {
  title: string; description: string; type: SessionType; startsAt: string; durationMin: number; capacity?: number;
  access: LiveSession["access"]; courseId?: string; stageId?: number; pricePaise?: number; hostIds?: string[]; joinUrl?: string;
  /** The YouTube Live video id; "" removes it; left out, an edit keeps the one it has. */
  youtubeId?: string;
}

/** Creates or edits a session. A new time is emailed to everyone registered; added seats go to the waitlist. */
export async function saveSession(db: Db, viewer: Viewer, id: string | null, input: SessionInput, now = new Date()): Promise<string> {
  const start = new Date(input.startsAt);
  if (input.title.trim().length < 5) throw new AppError("title_required", "Give the session a title of at least 5 characters.", 422);
  if (Number.isNaN(start.getTime())) throw new AppError("start_required", "Choose the start date and time.", 422);
  if (!Number.isInteger(input.durationMin) || input.durationMin < 15 || input.durationMin > 480) throw new AppError("duration", "The length must be between 15 and 480 minutes.", 422);
  if (input.capacity !== undefined && (!Number.isInteger(input.capacity) || input.capacity < 1)) throw new AppError("capacity", "Capacity must be at least 1.", 422);
  if (input.access === "course" && !input.courseId) throw new AppError("course_required", "Choose the course whose learners may join.", 422);
  if (input.access === "paid" && !(input.pricePaise && input.pricePaise > 0)) throw new AppError("price_required", "Set a ticket price above zero.", 422);
  const urlProblem = checkMeetingUrl(input.joinUrl ?? "");
  if (urlProblem) throw new AppError("join_url", urlProblem, 422);
  if (input.youtubeId && !isYouTubeId(input.youtubeId)) throw new AppError("youtube", "That is not a YouTube video link.", 422);
  if (input.access === "course" && !(await db.select({ id: t.courses.id }).from(t.courses).where(eq(t.courses.id, input.courseId!)).limit(1)).length) throw new AppError("course_required", "Choose the course whose learners may join.", 422);
  if (input.hostIds?.length && !managesAll(viewer)) throw new AppError("forbidden", "Only session managers can choose the hosts.", 403);
  if (input.hostIds?.length && (await db.select({ id: t.users.id }).from(t.users).where(inArray(t.users.id, input.hostIds))).length !== new Set(input.hostIds).size) throw new AppError("hosts", "Choose hosts from the list.", 422);

  const values = {
    title: input.title.trim(), description: input.description.trim(), type: input.type, startsAt: start, durationMin: input.durationMin, capacity: input.capacity ?? null, access: input.access,
    courseId: input.access === "course" ? input.courseId! : null, stageId: input.stageId ?? null, pricePaise: input.access === "paid" ? input.pricePaise! : null,
    ...(input.joinUrl !== undefined ? { joinUrl: input.joinUrl.trim() } : {}), // left out, an edit keeps the link it has
    ...(input.youtubeId !== undefined ? { youtubeId: input.youtubeId || null } : {}),
  };
  const savedId = await db.transaction(async (tx) => {
    if (!id) {
      if (start <= now) throw new AppError("past", "The start time is in the past.", 422);
      const base = slugify(values.title) || "session";
      let slug = base;
      for (let i = 2; (await tx.select({ id: t.liveSessions.id }).from(t.liveSessions).where(eq(t.liveSessions.slug, slug)).limit(1)).length; i++) slug = `${base}-${i}`;
      const [row] = await tx.insert(t.liveSessions).values({ ...values, slug, hostIds: input.hostIds?.length ? input.hostIds : [viewer.id], registered: 0, status: "scheduled" }).returning({ id: t.liveSessions.id });
      await recordAudit(tx, { actorId: viewer.id, action: "session.created", entity: `Session ${row.id}`, detail: values.title });
      return row.id;
    }
    const s = await manageable(tx, viewer, id, true);
    if (s.status === "cancelled" || s.status === "ended") throw new AppError("bad_state", "This session is already over.", 409);
    if (values.capacity !== null && values.capacity < s.registered) throw new AppError("capacity", `Capacity can't be lower than the ${s.registered} people already registered.`, 422);
    if (s.access === "paid" && values.access !== "paid" && s.registered > 0) throw new AppError("paid_tickets", "People have bought tickets, so this session must stay paid.", 409);
    const [updated] = await tx.update(t.liveSessions).set({ ...values, ...(input.hostIds?.length ? { hostIds: input.hostIds } : {}) }).where(eq(t.liveSessions.id, id)).returning();
    if (s.startsAt.getTime() !== start.getTime()) {
      const seated = await tx.select().from(t.sessionRegistrations).where(and(eq(t.sessionRegistrations.sessionId, id), inArray(t.sessionRegistrations.status, ["registered", "waitlist"])));
      for (const r of seated) {
        await queueEmail(tx, r.email, "live.rescheduled", { name: r.name, session: updated.title, time: istText(start) }, now);
        if (r.userId) await notifyUser(tx, r.userId, "live", "Session time changed", updated.title, `/live/${updated.slug}`);
      }
    }
    await fillSeats(tx, updated, now);
    await recordAudit(tx, { actorId: viewer.id, action: "session.updated", entity: `Session ${id}`, detail: updated.title });
    return id;
  });
  invalidatePublic();
  return savedId;
}

/** Cancels a session, tells everyone registered and refunds paid tickets in full (FR-INS-12). */
export async function cancelSession(db: Db, viewer: Viewer, id: string, now = new Date()): Promise<void> {
  await db.transaction(async (tx) => {
    const s = await manageable(tx, viewer, id, true);
    if (s.status === "ended" || s.status === "cancelled") throw new AppError("bad_state", "This session is already over.", 409);
    await tx.update(t.liveSessions).set({ status: "cancelled" }).where(eq(t.liveSessions.id, id));
    // Unpaid ticket orders close now; a payment that still arrives is flagged for a refund, not seated.
    const pending = await tx.select({ id: t.orders.id }).from(t.orders).innerJoin(t.orderItems, eq(t.orderItems.orderId, t.orders.id)).where(and(eq(t.orders.status, "pending"), eq(t.orderItems.type, "session"), eq(t.orderItems.refId, id)));
    if (pending.length) await tx.update(t.orders).set({ status: "expired", failureReason: "The session was cancelled." }).where(inArray(t.orders.id, pending.map((o) => o.id)));
    const regs = await tx.select().from(t.sessionRegistrations).where(and(eq(t.sessionRegistrations.sessionId, id), inArray(t.sessionRegistrations.status, ["registered", "waitlist"])));
    for (const r of regs) {
      let refunded = false;
      if (r.userId && s.access === "paid") {
        const paidOrders = await tx.select({ id: t.orders.id }).from(t.orders).innerJoin(t.orderItems, eq(t.orderItems.orderId, t.orders.id))
          .where(and(eq(t.orders.userId, r.userId), inArray(t.orders.status, ["paid", "partially_refunded"]), eq(t.orderItems.type, "session"), eq(t.orderItems.refId, id)));
        for (const o of paidOrders) refunded = !!(await autoRefund(tx, o.id, `session:${id}`, "The session was cancelled.", now)) || refunded;
      }
      await queueEmail(tx, r.email, "live.cancelled", { name: r.name, session: s.title, time: istText(s.startsAt), refundLine: refunded ? " Your ticket is refunded in full." : "" }, now);
      if (r.userId) await notifyUser(tx, r.userId, "live", "Session cancelled", s.title, `/live/${s.slug}`);
    }
    await recordAudit(tx, { actorId: viewer.id, action: "session.cancelled", entity: `Session ${id}`, detail: `${s.title}; ${regs.length} people told` });
  });
  invalidatePublic();
}

/**
 * Ends the session (feedback opens). A session streamed on YouTube Live keeps the same video as its recording (FR-LIVE-13),
 * so the recording is available at once.
 */
export async function endSession(db: Db, viewer: Viewer, id: string): Promise<void> {
  const s = await manageable(db, viewer, id);
  if (s.status === "cancelled") throw new AppError("bad_state", "This session was cancelled.", 409);
  await db.update(t.liveSessions).set({ status: "ended", recordingAvailable: !!s.youtubeId }).where(eq(t.liveSessions.id, id));
  invalidatePublic();
}

export async function markAttendance(db: Db, viewer: Viewer, registrationId: string, status: "attended" | "absent" | "registered"): Promise<void> {
  const [r] = await db.select().from(t.sessionRegistrations).where(eq(t.sessionRegistrations.id, registrationId)).limit(1);
  if (!r) throw new AppError("not_found", "Registration not found.", 404);
  await manageable(db, viewer, r.sessionId);
  if (r.status === "cancelled" || r.status === "waitlist") throw new AppError("bad_state", "Only seated people can be marked.", 409);
  await db.update(t.sessionRegistrations).set({ status }).where(eq(t.sessionRegistrations.id, registrationId));
}

/** The sessions this person runs (all of them for session managers), with registrations and feedback. Includes join links. */
export async function studioSessions(db: Db, viewer: Viewer) {
  const sessions = await db.select().from(t.liveSessions).where(managesAll(viewer) ? undefined : sql`${viewer.id} = any(${t.liveSessions.hostIds})`).orderBy(asc(t.liveSessions.startsAt));
  const ids = sessions.map((s) => s.id);
  const [regs, feedback] = ids.length
    ? await Promise.all([
        db.select().from(t.sessionRegistrations).where(and(inArray(t.sessionRegistrations.sessionId, ids), ne(t.sessionRegistrations.status, "cancelled"))).orderBy(asc(t.sessionRegistrations.createdAt)),
        db.select().from(t.sessionFeedback).where(inArray(t.sessionFeedback.sessionId, ids)),
      ])
    : [[], []];
  return { sessions: sessions.map((s) => toSession(s, true, true)), registrations: regs.map(toRegistration), sessionFeedback: feedback.map(toFeedback) };
}
