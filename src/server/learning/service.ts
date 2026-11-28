import { and, desc, eq, gt, inArray, isNull, or, sql } from "drizzle-orm";
import { randomInt } from "node:crypto";

import { DEFAULT_SETTINGS } from "~/data/admin";
import { AppError } from "~/lib/errors";
import { lessonLock, newCertificateNo, VIDEO_COMPLETE_AT } from "~/lib/learning";
import { allLessons, courseMinutes } from "~/lib/selectors";
import type { AppState, Assignment, Certificate, Course, Enrolment, Lesson, LessonProgress, AppNotification, Quiz, QuizAttempt, Review, Submission } from "~/lib/types";
import { recordAudit } from "../audit";
import { assembleCourses } from "../catalogue/snapshot";
import { invalidatePublic } from "../catalogue/cache";
import type { Db } from "../db/client";
import * as t from "../db/schema";
import { enqueue } from "../jobs/runner";
import { dbFileStore } from "../providers/files";

const iso = (d: Date | null | undefined) => d?.toISOString();
const secureRandom = () => randomInt(0, 1_000_000) / 1_000_000;

export const REVIEW_MIN_PROGRESS_PCT = 25;
const ALLOWED_FILES = /\.(pdf|docx?|xlsx?|pptx?|zip|txt)$/i;

// ---- Row to browser shape ----

const toEnrolment = (e: typeof t.enrolments.$inferSelect): Enrolment => ({ id: e.id, userId: e.userId, courseId: e.courseId, source: e.source as Enrolment["source"], orderId: e.orderId ?? undefined, startsAt: e.startsAt.toISOString(), expiresAt: iso(e.expiresAt) ?? null, status: e.status as Enrolment["status"], completedAt: iso(e.completedAt) });
const toProgress = (p: typeof t.lessonProgress.$inferSelect): LessonProgress => ({ userId: p.userId, lessonId: p.lessonId, courseId: p.courseId, status: p.status as LessonProgress["status"], positionSec: p.positionSec, completedAt: iso(p.completedAt) });
const toAttempt = (a: typeof t.quizAttempts.$inferSelect): QuizAttempt => ({ id: a.id, userId: a.userId, quizId: a.quizId, courseId: a.courseId, answers: a.answers as QuizAttempt["answers"], scorePct: a.scorePct, passed: a.passed, createdAt: a.createdAt.toISOString() });
export const toSubmission = (s: typeof t.submissions.$inferSelect): Submission => ({ id: s.id, assignmentId: s.assignmentId, courseId: s.courseId, userId: s.userId, text: s.text, fileName: s.fileName ?? undefined, status: s.status as Submission["status"], grade: s.grade ?? undefined, feedback: s.feedback ?? undefined, submittedAt: s.submittedAt.toISOString(), gradedAt: iso(s.gradedAt) });
const toReview = (r: typeof t.reviews.$inferSelect): Review => ({ id: r.id, courseId: r.courseId, userId: r.userId ?? undefined, authorName: r.authorName, rating: r.rating, text: r.text, createdAt: r.createdAt.toISOString(), reply: (r.reply as Review["reply"]) ?? undefined, status: r.status as Review["status"] });
export const toCertificate = (c: typeof t.certificates.$inferSelect): Certificate => ({ id: c.id, certificateNo: c.certificateNo, userId: c.userId, courseId: c.courseId ?? undefined, bundleId: c.bundleId ?? undefined, recipientName: c.recipientName, title: c.title, hours: Number(c.hours), type: c.type as Certificate["type"], issuedAt: c.issuedAt.toISOString(), status: c.status as Certificate["status"], revokedReason: c.revokedReason ?? undefined, nameCorrection: (c.nameCorrection as Certificate["nameCorrection"]) ?? undefined });
export const toQuiz = (q: typeof t.quizzes.$inferSelect): Quiz => ({ id: q.id, courseId: q.courseId, lessonId: q.lessonId, title: q.title, passPct: q.passPct, questions: q.questions as Quiz["questions"] });
export const toAssignment = (a: typeof t.assignments.$inferSelect): Assignment => ({ id: a.id, courseId: a.courseId, lessonId: a.lessonId, title: a.title, brief: a.brief, rubric: a.rubric as string[], maxMb: a.maxMb });
const toNotification = (n: typeof t.notifications.$inferSelect): AppNotification => ({ id: n.id, userId: n.userId, category: n.category as AppNotification["category"], title: n.title, body: n.body, href: n.href ?? undefined, read: n.read, createdAt: n.createdAt.toISOString() });

/** A quiz as a learner sees it before answering: no correct answers, no explanations. */
const withoutAnswers = (q: Quiz): Quiz => ({ ...q, questions: q.questions.map((x) => ({ ...x, correct: [], explanation: "" })) });

async function certificateSettings(db: Db): Promise<AppState["settings"]["certificate"]> {
  const [row] = await db.select().from(t.appSettings).where(eq(t.appSettings.key, "settings")).limit(1);
  return { ...DEFAULT_SETTINGS.certificate, ...((row?.value as Partial<AppState["settings"]> | undefined)?.certificate ?? {}) };
}

// ---- Access ----

const liveClause = (now: Date) => and(eq(t.enrolments.status, "active"), or(isNull(t.enrolments.expiresAt), gt(t.enrolments.expiresAt, now)));

/** The learner's live enrolment in a course, or a 403. Expired, revoked and other people's enrolments do not count. */
export async function requireEnrolment(db: Db, userId: string, courseId: string, now: Date) {
  const [e] = await db.select().from(t.enrolments).where(and(eq(t.enrolments.userId, userId), eq(t.enrolments.courseId, courseId), liveClause(now))).orderBy(t.enrolments.startsAt).limit(1);
  if (!e) throw new AppError("no_access", "You don't have access to this course.", 403);
  return e;
}

async function courseById(db: Db, courseId: string): Promise<Course> {
  const rows = await db.select().from(t.courses).where(eq(t.courses.id, courseId)).limit(1);
  if (!rows.length) throw new AppError("not_found", "Course not found.", 404);
  return (await assembleCourses(db, rows))[0];
}

async function completedIn(db: Db, userId: string, courseId: string) {
  const rows = await db.select({ id: t.lessonProgress.lessonId }).from(t.lessonProgress).where(and(eq(t.lessonProgress.userId, userId), eq(t.lessonProgress.courseId, courseId), eq(t.lessonProgress.status, "completed")));
  return new Set(rows.map((r) => r.id));
}

/**
 * Everything a change to a lesson needs: the course, the lesson, a live enrolment, and the lesson open (drip and sequential
 * locks are checked here, not trusted from the browser).
 */
async function openLesson(db: Db, userId: string, lessonId: string, now: Date) {
  const [row] = await db.select({ courseId: t.lessons.courseId }).from(t.lessons).where(eq(t.lessons.id, lessonId)).limit(1);
  if (!row) throw new AppError("not_found", "Lesson not found.", 404);
  const enrolment = await requireEnrolment(db, userId, row.courseId, now);
  const course = await courseById(db, row.courseId);
  const lesson = allLessons(course).find((l) => l.id === lessonId)!;
  const done = await completedIn(db, userId, course.id);
  const lock = lessonLock(course, lesson, { startsAt: enrolment.startsAt.toISOString() }, done, now.getTime());
  if (lock.locked) throw new AppError("locked", lock.reason === "drip" ? "This lesson is not open yet." : `Complete “${lock.blockedBy.title}” first.`, 403);
  return { course, lesson, done };
}

// ---- Completion and certificates ----

async function notify(db: Db, userId: string, title: string, body: string, href: string) {
  await db.insert(t.notifications).values({ userId, category: "learning", title, body, href });
}

/** Issues a certificate unless the learner already holds a valid one (the database enforces one per course). */
async function issue(db: Db, values: Omit<typeof t.certificates.$inferInsert, "certificateNo">): Promise<boolean> {
  for (let i = 0; i < 3; i++) {
    const inserted = await db.insert(t.certificates).values({ ...values, certificateNo: newCertificateNo(secureRandom) }).onConflictDoNothing().returning({ id: t.certificates.id });
    if (inserted.length) return true;
    const held = values.courseId
      ? await db.select({ id: t.certificates.id }).from(t.certificates).where(and(eq(t.certificates.userId, values.userId), eq(t.certificates.courseId, values.courseId), eq(t.certificates.status, "valid"))).limit(1)
      : await db.select({ id: t.certificates.id }).from(t.certificates).where(and(eq(t.certificates.userId, values.userId), eq(t.certificates.bundleId, values.bundleId!), eq(t.certificates.status, "valid"))).limit(1);
    if (held.length) return false; // otherwise the number clashed: try a new one
  }
  throw new AppError("certificate_failed", "We could not issue the certificate. Please try again.", 500);
}

/** A learning-path certificate when the learner bought that path and has now completed every course in it (FR-CERT-05). */
async function issueLearningPaths(db: Db, user: typeof t.users.$inferSelect, now: Date) {
  const bought = await db.select({ bundleId: t.orderItems.refId }).from(t.orderItems).innerJoin(t.orders, eq(t.orders.id, t.orderItems.orderId))
    .where(and(eq(t.orders.userId, user.id), inArray(t.orders.status, ["paid", "partially_refunded"]), eq(t.orderItems.type, "bundle")));
  if (!bought.length) return;
  const paths = await db.select().from(t.bundles).where(and(inArray(t.bundles.id, bought.map((b) => b.bundleId)), eq(t.bundles.isLearningPath, true)));
  for (const path of paths) {
    const links = await db.select({ courseId: t.bundleCourses.courseId }).from(t.bundleCourses).where(eq(t.bundleCourses.bundleId, path.id));
    if (!links.length) continue;
    const courses = await assembleCourses(db, await db.select().from(t.courses).where(inArray(t.courses.id, links.map((l) => l.courseId))));
    const done = new Set((await db.select({ id: t.lessonProgress.lessonId }).from(t.lessonProgress).where(and(eq(t.lessonProgress.userId, user.id), eq(t.lessonProgress.status, "completed")))).map((r) => r.id));
    if (!courses.every((c) => allLessons(c).every((l) => done.has(l.id)))) continue;
    const hours = Math.round(courses.reduce((s, c) => s + courseMinutes(c), 0) / 6) / 10;
    if (await issue(db, { userId: user.id, bundleId: path.id, recipientName: user.fullName, title: `${path.title} learning path`, hours: String(hours), type: "learning_path", issuedAt: now })) {
      await notify(db, user.id, "Learning path certificate issued", `You completed ${path.title}.`, "/certificates");
    }
  }
}

/** After a lesson is completed: mark the enrolment complete and issue certificates when the course is done (FR-CERT-01). */
async function afterCompletion(db: Db, userId: string, course: Course, now: Date) {
  const lessons = allLessons(course);
  const done = await completedIn(db, userId, course.id);
  const { minCompletionPct } = await certificateSettings(db);
  if (!lessons.length || lessons.filter((l) => done.has(l.id)).length < Math.ceil((lessons.length * minCompletionPct) / 100)) return;
  await db.update(t.enrolments).set({ completedAt: now }).where(and(eq(t.enrolments.userId, userId), eq(t.enrolments.courseId, course.id), liveClause(now), isNull(t.enrolments.completedAt)));
  const [user] = await db.select().from(t.users).where(eq(t.users.id, userId)).limit(1);
  await issueLearningPaths(db, user, now);
  const hours = Math.max(1, Math.round(courseMinutes(course) / 6) / 10);
  if (await issue(db, { userId, courseId: course.id, recipientName: user.fullName, title: course.title, hours: String(hours), type: "completion", issuedAt: now })) {
    await notify(db, userId, "Certificate issued", `Your certificate for ${course.title} is ready.`, "/certificates");
    await enqueue(db, "email.send", { to: user.email, subject: `Your certificate: ${course.title}`, text: "Congratulations on completing the course. Your certificate is ready in your account.", template: "learning.certificate_issued" }, now);
  }
}

/** Marks a lesson done (once) inside a transaction, then checks for completion. */
async function complete(db: Db, userId: string, course: Course, lesson: Lesson, now: Date, positionSec?: number) {
  await db.transaction(async (tx) => {
    const set = { status: "completed", completedAt: now, ...(positionSec !== undefined && { positionSec }) };
    const changed = await tx.insert(t.lessonProgress).values({ userId, lessonId: lesson.id, courseId: course.id, positionSec: positionSec ?? 0, ...set })
      .onConflictDoUpdate({ target: [t.lessonProgress.userId, t.lessonProgress.lessonId], set, setWhere: sql`${t.lessonProgress.status} <> 'completed'` }).returning({ id: t.lessonProgress.lessonId });
    if (changed.length) await afterCompletion(tx as unknown as Db, userId, course, now);
  });
}

// ---- What the learner does ----

/** Free courses enrol at once, with no order or payment (paid enrolment arrives with commerce in B4). */
export async function enrolFree(db: Db, userId: string, courseId: string, now = new Date()): Promise<void> {
  const [course] = await db.select().from(t.courses).where(and(eq(t.courses.id, courseId), eq(t.courses.status, "published"))).limit(1);
  if (!course) throw new AppError("not_found", "Course not found.", 404);
  if (course.pricePaise > 0) throw new AppError("not_free", "This course is not free.", 422);
  const held = await db.select({ id: t.enrolments.id }).from(t.enrolments).where(and(eq(t.enrolments.userId, userId), eq(t.enrolments.courseId, courseId), liveClause(now))).limit(1);
  if (held.length) return;
  const expiresAt = course.accessDays ? new Date(now.getTime() + course.accessDays * 86400e3) : null;
  const inserted = await db.insert(t.enrolments).values({ userId, courseId, source: "free", startsAt: now, expiresAt, status: "active" }).onConflictDoNothing().returning({ id: t.enrolments.id });
  if (inserted.length) {
    await db.update(t.courses).set({ enrolmentCount: sql`${t.courses.enrolmentCount} + 1` }).where(eq(t.courses.id, courseId));
    invalidatePublic();
  }
}

/** Saves the playback position. Past 90% the lesson counts as watched (FR-CRS-03). Returns true when this call completed it. */
export async function saveProgress(db: Db, userId: string, lessonId: string, positionSec: number, now = new Date()): Promise<boolean> {
  const { course, lesson, done } = await openLesson(db, userId, lessonId, now);
  if (done.has(lessonId)) return false;
  const total = lesson.durationMin * 60;
  const position = Math.max(0, Math.min(Math.round(positionSec), total || Math.round(positionSec)));
  if (lesson.type === "video" && total > 0 && position >= total * VIDEO_COMPLETE_AT) {
    await complete(db, userId, course, lesson, now, position);
    return true;
  }
  await db.insert(t.lessonProgress).values({ userId, lessonId, courseId: course.id, status: "in_progress", positionSec: position })
    .onConflictDoUpdate({ target: [t.lessonProgress.userId, t.lessonProgress.lessonId], set: { positionSec: position }, setWhere: sql`${t.lessonProgress.status} <> 'completed'` });
  return false;
}

/** Manual "mark as complete" for reading, file and link lessons, and to undo it. */
export async function setLessonComplete(db: Db, userId: string, lessonId: string, completeIt: boolean, now = new Date()): Promise<void> {
  const { course, lesson } = await openLesson(db, userId, lessonId, now);
  if (lesson.type === "quiz" || lesson.type === "assignment") throw new AppError("not_manual", "This lesson is completed by taking the quiz or submitting the assignment.", 422);
  if (completeIt) return complete(db, userId, course, lesson, now);
  await db.update(t.lessonProgress).set({ status: "in_progress", completedAt: null }).where(and(eq(t.lessonProgress.userId, userId), eq(t.lessonProgress.lessonId, lessonId)));
}

export function scoreQuiz(quiz: Quiz, answers: Record<string, string[]>): number {
  const right = quiz.questions.filter((q) => {
    const given = [...new Set(answers[q.id] ?? [])].sort();
    const want = [...q.correct].sort();
    return given.length === want.length && given.every((x, i) => x === want[i]);
  }).length;
  return quiz.questions.length ? Math.round((right / quiz.questions.length) * 100) : 0;
}

/** Marks the answers on the server. The reply carries the full quiz, so the learner sees the right answers only after submitting. */
export async function submitQuiz(db: Db, userId: string, quizId: string, answers: Record<string, string[]>, now = new Date()): Promise<{ attempt: QuizAttempt; quiz: Quiz }> {
  const [row] = await db.select().from(t.quizzes).where(eq(t.quizzes.id, quizId)).limit(1);
  if (!row) throw new AppError("not_found", "Quiz not found.", 404);
  const quiz = toQuiz(row);
  const { course, lesson } = await openLesson(db, userId, quiz.lessonId, now);
  if (!quiz.questions.length) throw new AppError("empty_quiz", "This quiz has no questions yet.", 409);
  if (quiz.questions.some((q) => !(answers[q.id]?.length))) throw new AppError("incomplete", "Answer every question before submitting.", 422);
  const scorePct = scoreQuiz(quiz, answers);
  const kept = Object.fromEntries(quiz.questions.map((q) => [q.id, (answers[q.id] ?? []).filter((a) => q.options.some((o) => o.id === a))]));
  const [saved] = await db.insert(t.quizAttempts).values({ userId, quizId, courseId: quiz.courseId, answers: kept, scorePct, passed: scorePct >= quiz.passPct, createdAt: now }).returning();
  if (saved.passed) await complete(db, userId, course, lesson, now);
  return { attempt: toAttempt(saved), quiz };
}

export interface UploadedFile { name: string; mime: string; data: Buffer }

/** Submit or resubmit (until graded). The optional file is checked and kept in the database (decision D3: 4 MB at launch). */
export async function submitAssignment(db: Db, userId: string, assignmentId: string, input: { text: string; file?: UploadedFile; keepFile?: boolean }, now = new Date()): Promise<Submission> {
  const [row] = await db.select().from(t.assignments).where(eq(t.assignments.id, assignmentId)).limit(1);
  if (!row) throw new AppError("not_found", "Assignment not found.", 404);
  const { course, lesson } = await openLesson(db, userId, row.lessonId, now);
  const text = input.text.trim();
  if (text.length < 20) throw new AppError("too_short", "Write at least a few sentences (20 characters).", 422);
  if (text.length > 20000) throw new AppError("too_long", "Keep the answer under 20,000 characters.", 422);
  if (input.file && !ALLOWED_FILES.test(input.file.name)) throw new AppError("bad_file", "Attach a PDF, Word, Excel, PowerPoint, text or ZIP file.", 422);
  if (input.file && input.file.data.length > row.maxMb * 1024 * 1024) throw new AppError("file_too_big", `The file is larger than ${row.maxMb} MB.`, 422);
  const [current] = await db.select().from(t.submissions).where(and(eq(t.submissions.assignmentId, assignmentId), eq(t.submissions.userId, userId))).limit(1);
  if (current?.status === "graded") throw new AppError("already_graded", "This assignment is already graded.", 409);

  const store = dbFileStore(db);
  const uploaded = input.file ? await store.put({ name: input.file.name, mime: input.file.mime || "application/octet-stream", data: input.file.data, ownerId: userId }) : null;
  const keep = !uploaded && input.keepFile !== false && current?.fileId;
  const values = { text, fileId: uploaded?.id ?? (keep ? current!.fileId : null), fileName: uploaded ? input.file!.name : keep ? current!.fileName : null, status: "submitted", grade: null, feedback: null, submittedAt: now, gradedAt: null };
  const [saved] = await db.insert(t.submissions).values({ assignmentId, courseId: row.courseId, userId, ...values })
    .onConflictDoUpdate({ target: [t.submissions.assignmentId, t.submissions.userId], set: values }).returning();
  if (current?.fileId && current.fileId !== saved.fileId) await store.remove(current.fileId);
  await complete(db, userId, course, lesson, now);
  return toSubmission(saved);
}

/** One review per learner per course, editable (FR-REV-01..03). Needs some progress first. The course rating is recomputed. */
export async function saveReview(db: Db, userId: string, input: { courseId: string; rating: number; text: string }, now = new Date()): Promise<Review> {
  await requireEnrolment(db, userId, input.courseId, now);
  const course = await courseById(db, input.courseId);
  const lessons = allLessons(course);
  const done = (await completedIn(db, userId, course.id)).size;
  if (lessons.length && (done / lessons.length) * 100 < REVIEW_MIN_PROGRESS_PCT) throw new AppError("too_early", `Complete at least ${REVIEW_MIN_PROGRESS_PCT}% of the course before reviewing it.`, 403);
  if (!(Number.isInteger(input.rating) && input.rating >= 1 && input.rating <= 5)) throw new AppError("rating_required", "Choose a star rating.", 422);
  const text = input.text.trim();
  if (text.length < 10) throw new AppError("too_short", "Write at least a sentence (10 characters).", 422);
  const [user] = await db.select({ fullName: t.users.fullName }).from(t.users).where(eq(t.users.id, userId)).limit(1);
  const saved = await db.transaction(async (tx) => {
    const [r] = await tx.insert(t.reviews).values({ courseId: course.id, userId, authorName: user.fullName, rating: input.rating, text, createdAt: now })
      .onConflictDoUpdate({ target: [t.reviews.courseId, t.reviews.userId], targetWhere: sql`${t.reviews.userId} is not null`, set: { rating: input.rating, text, authorName: user.fullName } }).returning();
    const [agg] = await tx.select({ n: sql<number>`count(*)::int`, avg: sql<string>`coalesce(avg(${t.reviews.rating}), 0)` }).from(t.reviews).where(and(eq(t.reviews.courseId, course.id), eq(t.reviews.status, "visible")));
    await tx.update(t.courses).set({ rating: (Math.round(Number(agg.avg) * 10) / 10).toFixed(2), ratingCount: agg.n }).where(eq(t.courses.id, course.id));
    return r;
  });
  invalidatePublic();
  return toReview(saved);
}

/** One-time name correction request for one of the learner's certificates, decided by an admin (FR-CERT-06). */
export async function requestNameCorrection(db: Db, userId: string, certificateId: string, requestedName: string, now = new Date()): Promise<Certificate> {
  const [cert] = await db.select().from(t.certificates).where(and(eq(t.certificates.id, certificateId), eq(t.certificates.userId, userId))).limit(1);
  if (!cert) throw new AppError("not_found", "Certificate not found.", 404);
  const used = await db.select({ id: t.certificates.id }).from(t.certificates).where(and(eq(t.certificates.userId, userId), sql`${t.certificates.nameCorrection} is not null`)).limit(1);
  if (used.length) throw new AppError("already_used", "The one-time name correction was already used on one of your certificates.", 409);
  const name = requestedName.trim().replace(/\s+/g, " ");
  if (name.length < 2 || name.length > 120 || name === cert.recipientName) throw new AppError("invalid_name", "Enter the corrected name.", 422);
  const nameCorrection = { requestedName: name, status: "pending", requestedAt: now.toISOString() };
  const [saved] = await db.transaction(async (tx) => {
    const r = await tx.update(t.certificates).set({ nameCorrection }).where(eq(t.certificates.id, certificateId)).returning();
    await recordAudit(tx, { actorId: userId, action: "certificate.name_correction_requested", entity: cert.certificateNo, detail: `Requested name "${name}"` });
    return r;
  });
  return toCertificate(saved);
}

/** Public check of a certificate number (FR-CERT-04): only what is printed on the certificate, nothing else about the person. */
export async function verifyCertificate(db: Db, certificateNo: string) {
  const [c] = await db.select().from(t.certificates).where(eq(t.certificates.certificateNo, certificateNo.trim().toUpperCase())).limit(1);
  if (!c) throw new AppError("not_found", "Certificate not found.", 404);
  return { certificateNo: c.certificateNo, recipientName: c.recipientName, title: c.title, hours: Number(c.hours), type: c.type, issuedAt: c.issuedAt.toISOString(), status: c.status, revokedReason: c.revokedReason ?? undefined };
}

export async function markNotificationsRead(db: Db, userId: string, ids?: string[]) {
  await db.update(t.notifications).set({ read: true }).where(and(eq(t.notifications.userId, userId), ids ? inArray(t.notifications.id, ids.length ? ids : [""]) : undefined));
}

/**
 * Who may grade a course's work: content managers, the course's own instructors, and teaching assistants (who hold the grading
 * permission without authoring courses). An instructor cannot grade someone else's course.
 */
export async function mayGrade(db: Db, viewer: { id: string; permissions: Set<string> }, courseId: string) {
  if (!viewer.permissions.has("assignment.grade")) return false;
  if (viewer.permissions.has("course.manage") || !viewer.permissions.has("course.manage_own")) return true;
  return (await db.select({ id: t.courseInstructors.userId }).from(t.courseInstructors).where(and(eq(t.courseInstructors.courseId, courseId), eq(t.courseInstructors.userId, viewer.id))).limit(1)).length > 0;
}

/** The learner's submitted file, for the learner and for staff who may grade the course. Always sent as a download. */
export async function submissionFile(db: Db, viewer: { id: string; permissions: Set<string> }, submissionId: string) {
  const [s] = await db.select().from(t.submissions).where(eq(t.submissions.id, submissionId)).limit(1);
  if (!s?.fileId) throw new AppError("not_found", "File not found.", 404);
  if (s.userId !== viewer.id && !(await mayGrade(db, viewer, s.courseId))) throw new AppError("not_found", "File not found.", 404);
  const file = await dbFileStore(db).get(s.fileId);
  if (!file) throw new AppError("not_found", "File not found.", 404);
  return { filename: file.name, data: file.data };
}

// ---- The learner's own data ----

export interface MyLearning {
  enrolments: Enrolment[]; progress: LessonProgress[]; quizAttempts: QuizAttempt[]; submissions: Submission[]; reviews: Review[]; certificates: Certificate[];
  announcements: AppState["announcements"]; quizzes: Quiz[]; assignments: Assignment[]; notifications: AppNotification[];
  /** Courses the learner can open that are not in the public catalogue (unlisted or archived after they enrolled). */
  courses: Course[];
  /** Lesson text and links of the courses the learner may open; the public catalogue only has them for preview lessons. */
  lessonContent: Record<string, { body?: string; url?: string }>;
}

export async function myLearning(db: Db, userId: string, now = new Date()): Promise<MyLearning> {
  const enrolRows = await db.select().from(t.enrolments).where(eq(t.enrolments.userId, userId));
  const live = [...new Set(enrolRows.filter((e) => e.status === "active" && (!e.expiresAt || e.expiresAt > now)).map((e) => e.courseId))];
  const [progress, attempts, subs, reviews, certs, notes] = await Promise.all([
    db.select().from(t.lessonProgress).where(eq(t.lessonProgress.userId, userId)),
    db.select().from(t.quizAttempts).where(eq(t.quizAttempts.userId, userId)).orderBy(t.quizAttempts.createdAt),
    db.select().from(t.submissions).where(eq(t.submissions.userId, userId)),
    db.select().from(t.reviews).where(eq(t.reviews.userId, userId)),
    db.select().from(t.certificates).where(eq(t.certificates.userId, userId)).orderBy(desc(t.certificates.issuedAt)),
    db.select().from(t.notifications).where(eq(t.notifications.userId, userId)).orderBy(desc(t.notifications.createdAt)).limit(100),
  ]);
  const [quizzes, assignments, announcements, courseRows, lessonRows] = live.length
    ? await Promise.all([
        db.select().from(t.quizzes).where(inArray(t.quizzes.courseId, live)),
        db.select().from(t.assignments).where(inArray(t.assignments.courseId, live)),
        db.select().from(t.announcements).where(inArray(t.announcements.courseId, live)).orderBy(desc(t.announcements.createdAt)),
        db.select().from(t.courses).where(and(inArray(t.courses.id, live), sql`${t.courses.status} <> 'published'`)),
        db.select({ id: t.lessons.id, body: t.lessons.body, url: t.lessons.url }).from(t.lessons).where(and(inArray(t.lessons.courseId, live), or(sql`${t.lessons.body} is not null`, sql`${t.lessons.url} is not null`))),
      ])
    : [[], [], [], [], []];
  return {
    enrolments: enrolRows.map(toEnrolment), progress: progress.map(toProgress), quizAttempts: attempts.map(toAttempt), submissions: subs.map(toSubmission), reviews: reviews.map(toReview),
    certificates: certs.map(toCertificate), notifications: notes.map(toNotification),
    announcements: announcements.map((a) => ({ id: a.id, courseId: a.courseId, authorId: a.authorId, title: a.title, body: a.body, createdAt: a.createdAt.toISOString() })),
    quizzes: quizzes.map((q) => withoutAnswers(toQuiz(q))), assignments: assignments.map(toAssignment),
    courses: (await assembleCourses(db, courseRows)).map(({ reviewNote: _n, ...c }) => { void _n; return c as Course; }),
    lessonContent: Object.fromEntries(lessonRows.map((l) => [l.id, { body: l.body ?? undefined, url: l.url ?? undefined }])),
  };
}
