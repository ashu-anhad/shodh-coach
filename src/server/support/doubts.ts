import { and, asc, desc, eq, gte, inArray, isNull, lt, sql } from "drizzle-orm";

import { AppError } from "~/lib/errors";
import { DOUBT_QUOTA, DOUBT_SLA_HOURS, type PlanTier } from "~/lib/support";
import type { Doubt, DoubtCategory } from "~/lib/types";
import { recordAudit } from "../audit";
import { siteSettings, toSubscription } from "../commerce/state";
import type { Db } from "../db/client";
import * as t from "../db/schema";
import { requireEnrolment } from "../learning/service";
import { notifyUser, queueEmail, userById } from "../messages";
import { downloadStored, storeUploads, type Upload } from "../uploads";
import { istMonthStart, tierFor } from "./plan";

type DoubtRow = typeof t.doubts.$inferSelect;
type ReplyRow = typeof t.doubtReplies.$inferSelect;
export interface Viewer { id: string; permissions: Set<string> }
const HOUR = 3600e3;
const WAITING = ["open", "in_progress", "reopened"];

export const toDoubt = (d: DoubtRow, replies: ReplyRow[]): Doubt => ({
  id: d.id, userId: d.userId, courseId: d.courseId ?? undefined, lessonId: d.lessonId ?? undefined, title: d.title ?? undefined, category: (d.category as DoubtCategory | null) ?? undefined, text: d.text,
  attachments: d.attachments, attachmentUrls: d.attachments.map((_, i) => (d.fileIds[i] ? `/api/doubts/${d.id}/files/${i}` : "")),
  status: d.status as Doubt["status"], rating: (d.rating as Doubt["rating"]) ?? undefined, assigneeId: d.assigneeId ?? undefined, escalated: d.escalated || undefined,
  createdAt: d.createdAt.toISOString(), dueAt: d.dueAt?.toISOString(),
  replies: replies.filter((r) => r.doubtId === d.id).map((r) => ({ id: r.id, by: r.authorId, byName: r.authorName, role: r.role as "learner" | "staff", text: r.text, createdAt: r.createdAt.toISOString() })),
});

async function withReplies(db: Db, rows: DoubtRow[]) {
  const replies = rows.length ? await db.select().from(t.doubtReplies).where(inArray(t.doubtReplies.doubtId, rows.map((d) => d.id))).orderBy(asc(t.doubtReplies.createdAt)) : [];
  return rows.map((d) => toDoubt(d, replies));
}
async function one(db: Db, id: string) {
  const [d] = await db.select().from(t.doubts).where(eq(t.doubts.id, id)).limit(1);
  return d ? (await withReplies(db, [d]))[0] : undefined;
}

const dueFrom = (now: Date, tier: PlanTier) => new Date(now.getTime() + DOUBT_SLA_HOURS[tier] * HOUR);

// ---- The learner (FR-SUP-01..05, 08) ----

export interface NewDoubt { courseId?: string; lessonId?: string; title?: string; category?: DoubtCategory; text: string }

/**
 * Posts a doubt from a lesson, a course or the support page. A course doubt needs live access to the course; a general
 * question counts against the plan's monthly quota. The answer deadline is fixed now from the plan (24 or 48 hours).
 */
export async function postDoubt(db: Db, userId: string, input: NewDoubt, files: Upload[], now = new Date()): Promise<Doubt> {
  const text = input.text.trim();
  if (text.length < 10) throw new AppError("too_short", "Describe your doubt in a sentence or two (10 characters).", 422);
  if (text.length > 10_000) throw new AppError("too_long", "Keep the doubt under 10,000 characters.", 422);
  const title = input.title?.trim().slice(0, 140);
  if (input.courseId) {
    await requireEnrolment(db, userId, input.courseId, now);
    if (input.lessonId && !(await db.select({ id: t.lessons.id }).from(t.lessons).where(and(eq(t.lessons.id, input.lessonId), eq(t.lessons.courseId, input.courseId))).limit(1)).length) throw new AppError("not_found", "Lesson not found.", 404);
  } else if ((title?.length ?? 0) < 5) throw new AppError("title_required", "Give your question a short title (5 characters or more).", 422);
  const id = await db.transaction(async (tx) => {
    await tx.select({ id: t.users.id }).from(t.users).where(eq(t.users.id, userId)).for("update"); // two posts at once cannot both take the last question of the month
    const tier = await tierFor(tx, userId, now);
    if (!input.courseId) {
      const [n] = await tx.select({ n: sql<number>`count(*)::int` }).from(t.doubts).where(and(eq(t.doubts.userId, userId), isNull(t.doubts.courseId), gte(t.doubts.createdAt, istMonthStart(now))));
      if (n.n >= DOUBT_QUOTA[tier]) throw new AppError("quota_reached", `You have used all ${DOUBT_QUOTA[tier]} general questions for this month. Questions about a course you own are still unlimited.`, 429);
    }
    const fileIds = await storeUploads(tx, files, userId);
    const [row] = await tx.insert(t.doubts).values({
      userId, courseId: input.courseId ?? null, lessonId: input.courseId ? (input.lessonId ?? null) : null, title: title || text.slice(0, 70), category: input.category ?? (input.courseId ? "course" : "other"),
      text, attachments: files.map((f) => f.name), fileIds, status: "open", createdAt: now, dueAt: dueFrom(now, tier),
    }).returning({ id: t.doubts.id });
    return row.id;
  });
  return (await one(db, id))!;
}

async function ownDoubt(tx: Db, userId: string, id: string) {
  const [d] = await tx.select().from(t.doubts).where(and(eq(t.doubts.id, id), eq(t.doubts.userId, userId))).for("update").limit(1);
  if (!d) throw new AppError("not_found", "Doubt not found.", 404);
  return d;
}

/** A follow-up from the learner. An answered or resolved doubt reopens with a new deadline. */
export async function replyToDoubt(db: Db, userId: string, id: string, text: string, now = new Date()): Promise<Doubt> {
  const body = text.trim();
  if (body.length < 2) throw new AppError("too_short", "Write a reply.", 422);
  await db.transaction(async (tx) => {
    const d = await ownDoubt(tx, userId, id);
    const user = await userById(tx, userId);
    await tx.insert(t.doubtReplies).values({ doubtId: id, authorId: userId, authorName: user.fullName, role: "learner", text: body.slice(0, 10_000), createdAt: now });
    if (d.status === "answered" || d.status === "resolved") await tx.update(t.doubts).set({ status: "reopened", dueAt: dueFrom(now, await tierFor(tx, userId, now)) }).where(eq(t.doubts.id, id));
  });
  return (await one(db, id))!;
}

export async function resolveDoubt(db: Db, userId: string, id: string): Promise<Doubt> {
  await db.transaction(async (tx) => {
    await ownDoubt(tx, userId, id);
    await tx.update(t.doubts).set({ status: "resolved" }).where(eq(t.doubts.id, id));
  });
  return (await one(db, id))!;
}

/** Helpful resolves it; not helpful reopens it with a new deadline (FR-SUP-05). Only after a staff answer. */
export async function rateDoubt(db: Db, userId: string, id: string, rating: "helpful" | "not_helpful", now = new Date()): Promise<Doubt> {
  await db.transaction(async (tx) => {
    await ownDoubt(tx, userId, id);
    const staff = await tx.select({ id: t.doubtReplies.id }).from(t.doubtReplies).where(and(eq(t.doubtReplies.doubtId, id), eq(t.doubtReplies.role, "staff"))).limit(1);
    if (!staff.length) throw new AppError("no_answer", "You can rate the answer once someone has replied.", 409);
    await tx.update(t.doubts).set(rating === "helpful" ? { rating, status: "resolved" } : { rating, status: "reopened", dueAt: dueFrom(now, await tierFor(tx, userId, now)) }).where(eq(t.doubts.id, id));
  });
  return (await one(db, id))!;
}

export async function myDoubts(db: Db, userId: string) {
  return withReplies(db, await db.select().from(t.doubts).where(eq(t.doubts.userId, userId)).orderBy(desc(t.doubts.createdAt)));
}

// ---- Staff (FR-INS-15, FR-ADM-22) ----

/**
 * Who may answer a doubt: support and anyone answering for every course (teaching assistants, content managers); an
 * instructor answers general questions and those in courses they teach.
 */
async function mayAnswer(db: Db, viewer: Viewer, d: Pick<DoubtRow, "courseId">) {
  if (viewer.permissions.has("support.manage")) return true;
  if (!viewer.permissions.has("doubt.answer")) return false;
  if (!d.courseId || viewer.permissions.has("course.manage") || !viewer.permissions.has("course.manage_own")) return true;
  return (await db.select({ id: t.courseInstructors.userId }).from(t.courseInstructors).where(and(eq(t.courseInstructors.courseId, d.courseId), eq(t.courseInstructors.userId, viewer.id))).limit(1)).length > 0;
}

async function answerable(tx: Db, viewer: Viewer, id: string) {
  const [d] = await tx.select().from(t.doubts).where(eq(t.doubts.id, id)).for("update").limit(1);
  if (!d || !(await mayAnswer(tx, viewer, d))) throw new AppError("not_found", "Doubt not found.", 404);
  return d;
}

export async function staffReply(db: Db, viewer: Viewer, id: string, text: string, now = new Date()): Promise<Doubt> {
  const body = text.trim();
  if (body.length < 5) throw new AppError("too_short", "Write an answer of at least 5 characters.", 422);
  await db.transaction(async (tx) => {
    const d = await answerable(tx, viewer, id);
    const [staff, learner] = await Promise.all([userById(tx, viewer.id), userById(tx, d.userId)]);
    await tx.insert(t.doubtReplies).values({ doubtId: id, authorId: viewer.id, authorName: staff.fullName, role: "staff", text: body.slice(0, 10_000), createdAt: now });
    await tx.update(t.doubts).set({ status: "answered", rating: null, assigneeId: d.assigneeId ?? viewer.id }).where(eq(t.doubts.id, id));
    await notifyUser(tx, d.userId, "support", "Your doubt was answered", d.title ?? d.text.slice(0, 60), `/doubts/${id}`);
    await queueEmail(tx, learner.email, "Your doubt was answered", `${staff.fullName} answered “${d.title ?? d.text.slice(0, 60)}”. Read it and rate the answer in your account.`, "support.doubt_answered", now);
  });
  return (await one(db, id))!;
}

/** "In progress", so others see someone is on it. */
export async function takeDoubt(db: Db, viewer: Viewer, id: string): Promise<Doubt> {
  await db.transaction(async (tx) => {
    const d = await answerable(tx, viewer, id);
    if (d.status === "open" || d.status === "reopened") await tx.update(t.doubts).set({ status: "in_progress", assigneeId: d.assigneeId ?? viewer.id }).where(eq(t.doubts.id, id));
  });
  return (await one(db, id))!;
}

/** Support assigns a doubt to someone who answers doubts, or escalates it (FR-ADM-22). */
export async function assignDoubt(db: Db, actor: Viewer, id: string, input: { assigneeId?: string | null; escalate?: boolean }): Promise<Doubt> {
  await db.transaction(async (tx) => {
    const [d] = await tx.select().from(t.doubts).where(eq(t.doubts.id, id)).for("update").limit(1);
    if (!d) throw new AppError("not_found", "Doubt not found.", 404);
    const assignee = input.assigneeId ? await userById(tx, input.assigneeId) : undefined;
    if (input.assigneeId && (!assignee || !assignee.roles.some((r) => ["instructor", "ta", "support", "super_admin"].includes(r)))) throw new AppError("assignee", "Choose someone who answers doubts.", 422);
    await tx.update(t.doubts).set({ assigneeId: input.assigneeId ?? null, ...(input.escalate ? { escalated: true } : {}) }).where(eq(t.doubts.id, id));
    if (assignee && assignee.id !== d.assigneeId) await notifyUser(tx, assignee.id, "support", "A doubt was assigned to you", d.title ?? d.text.slice(0, 60), "/studio/doubts");
    await recordAudit(tx, { actorId: actor.id, action: input.escalate ? "doubt.escalated" : "doubt.assigned", entity: `Doubt ${id}`, detail: assignee?.fullName ?? "unassigned" });
  });
  return (await one(db, id))!;
}

/** An attachment, for the learner who asked and anyone who may answer the doubt. */
export async function doubtFile(db: Db, viewer: Viewer, id: string, index: number) {
  const [d] = await db.select().from(t.doubts).where(eq(t.doubts.id, id)).limit(1);
  if (!d || (d.userId !== viewer.id && !(await mayAnswer(db, viewer, d)))) throw new AppError("not_found", "File not found.", 404);
  return downloadStored(db, d.fileIds[index] || undefined);
}

/**
 * The doubts this person may answer (the latest 300, waiting ones first), with the askers' names and memberships so the inbox
 * can show their plan. Instructors see general questions and their own courses.
 */
export async function staffDoubts(db: Db, viewer: Viewer) {
  const all = viewer.permissions.has("support.manage") || viewer.permissions.has("course.manage") || !viewer.permissions.has("course.manage_own");
  const own = all ? [] : (await db.select({ id: t.courseInstructors.courseId }).from(t.courseInstructors).where(eq(t.courseInstructors.userId, viewer.id))).map((r) => r.id);
  const scope = all ? undefined : own.length ? sql`(${t.doubts.courseId} is null or ${inArray(t.doubts.courseId, own)})` : isNull(t.doubts.courseId);
  const rows = await db.select().from(t.doubts).where(scope).orderBy(sql`${t.doubts.status} in ('open', 'in_progress', 'reopened') desc`, desc(t.doubts.createdAt)).limit(300);
  const askers = [...new Set(rows.flatMap((d) => [d.userId, ...(d.assigneeId ? [d.assigneeId] : [])]))];
  const [users, subs] = askers.length
    ? await Promise.all([
        db.select({ id: t.users.id, fullName: t.users.fullName, roles: t.users.roles }).from(t.users).where(inArray(t.users.id, askers)),
        db.select().from(t.subscriptions).where(inArray(t.subscriptions.userId, askers)),
      ])
    : [[], []];
  return { doubts: await withReplies(db, rows), users, subscriptions: subs.map(toSubscription) };
}

/**
 * Job `doubts.sla` (every 15 minutes): a waiting doubt past its deadline is escalated once (FR-SUP-04). The update itself
 * only matches doubts not yet escalated, so two runs at once cannot escalate the same doubt twice. Support is told in the app
 * and at the support address; the person assigned is told too.
 */
export async function escalateOverdue(db: Db, now = new Date()): Promise<number> {
  return db.transaction(async (tx) => {
    const late = await tx.update(t.doubts).set({ escalated: true }).where(and(inArray(t.doubts.status, WAITING), eq(t.doubts.escalated, false), lt(t.doubts.dueAt, now))).returning();
    if (!late.length) return 0;
    const support = await tx.select({ id: t.users.id }).from(t.users).where(and(sql`'support' = any(${t.users.roles})`, eq(t.users.status, "active")));
    const settings = await siteSettings(tx);
    for (const d of late) {
      const title = d.title ?? d.text.slice(0, 60);
      await recordAudit(tx, { actorId: null, action: "doubt.sla_breached", entity: `Doubt ${d.id}`, detail: `Due ${d.dueAt!.toISOString()}, still ${d.status}` });
      for (const id of new Set([...support.map((s) => s.id), ...(d.assigneeId ? [d.assigneeId] : [])])) await notifyUser(tx, id, "support", "Doubt overdue", title, id === d.assigneeId ? "/studio/doubts" : "/admin/doubts");
    }
    if (settings.branding.supportEmail) await queueEmail(tx, settings.branding.supportEmail, `${late.length} doubt${late.length === 1 ? " is" : "s are"} past the answer deadline`, late.map((d) => `- ${d.title ?? d.text.slice(0, 60)} (due ${d.dueAt!.toISOString()})`).join("\n"), "support.doubt_overdue", now);
    return late.length;
  });
}
