import { and, eq, inArray, notInArray, sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";

import { AppError } from "~/lib/errors";
import { type CourseAction, checkCourseAction, checkCourseDelete, needsReadiness, nextStatus } from "~/lib/courseLifecycle";
import { slugify, courseReadiness } from "~/lib/studio";
import { checkAssignment, checkCourseDetails, checkCurriculum, checkNewCourse, checkQuiz } from "~/lib/studioRules";
import type { Assignment, Course, Quiz, Section } from "~/lib/types";
import { recordAudit } from "../audit";
import { assembleCourses } from "../catalogue/snapshot";
import { invalidatePublic } from "../catalogue/cache";
import type { Db } from "../db/client";
import * as t from "../db/schema";
import { enqueue } from "../jobs/runner";

export interface Actor { id: string; permissions: Set<string> }
const MANAGE = "course.manage";
const MANAGE_OWN = "course.manage_own";
const mayStudio = (a: Actor) => a.permissions.has(MANAGE) || a.permissions.has(MANAGE_OWN);

async function instructorIdsOf(db: Db, courseId: string) {
  return (await db.select({ id: t.courseInstructors.userId }).from(t.courseInstructors).where(eq(t.courseInstructors.courseId, courseId))).map((r) => r.id);
}

/** Managers edit every course; an instructor only the courses they teach. */
export async function editable(db: Db, actor: Actor, courseId: string) {
  if (!mayStudio(actor)) throw new AppError("forbidden", "You don't have permission to do this.", 403);
  const [row] = await db.select().from(t.courses).where(eq(t.courses.id, courseId)).limit(1);
  if (!row) throw new AppError("not_found", "Course not found.", 404);
  if (!actor.permissions.has(MANAGE) && !(await instructorIdsOf(db, courseId)).includes(actor.id)) throw new AppError("forbidden", "You can only edit your own courses.", 403);
  return row;
}

export async function listStudioCourses(db: Db, actor: Actor): Promise<{ courses: Course[]; quizzes: Quiz[]; assignments: Assignment[] }> {
  if (!mayStudio(actor)) throw new AppError("forbidden", "You don't have permission to do this.", 403);
  const rows = actor.permissions.has(MANAGE)
    ? await db.select().from(t.courses)
    : await db.select({ c: t.courses }).from(t.courses).innerJoin(t.courseInstructors, eq(t.courseInstructors.courseId, t.courses.id)).where(eq(t.courseInstructors.userId, actor.id)).then((r) => r.map((x) => x.c));
  const courses = await assembleCourses(db, rows);
  const ids = courses.map((c) => c.id);
  const [quizzes, assignments] = ids.length ? await Promise.all([db.select().from(t.quizzes).where(inArray(t.quizzes.courseId, ids)), db.select().from(t.assignments).where(inArray(t.assignments.courseId, ids))]) : [[], []];
  return {
    courses,
    quizzes: quizzes.map((q) => ({ id: q.id, courseId: q.courseId, lessonId: q.lessonId, title: q.title, passPct: q.passPct, questions: q.questions as Quiz["questions"] })),
    assignments: assignments.map((a) => ({ id: a.id, courseId: a.courseId, lessonId: a.lessonId, title: a.title, brief: a.brief, rubric: a.rubric as string[], maxMb: a.maxMb })),
  };
}

const hueOf = (s: string) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 0) % 360;

export interface NewCourse { title: string; instructorId?: string; stageId?: number; categoryId?: string; pricePaise?: number }

export async function createCourse(db: Db, actor: Actor, input: NewCourse): Promise<string> {
  if (!mayStudio(actor)) throw new AppError("forbidden", "You don't have permission to do this.", 403);
  checkNewCourse(input);
  if (input.stageId !== undefined && !(await db.select({ id: t.stages.id }).from(t.stages).where(eq(t.stages.id, input.stageId)).limit(1)).length) throw new AppError("bad_stage", "Choose a PhD stage from the list.", 422);
  if (input.categoryId && !(await db.select({ id: t.categories.id }).from(t.categories).where(eq(t.categories.id, input.categoryId)).limit(1)).length) throw new AppError("bad_category", "Choose a category from the list.", 422);
  const instructor = input.instructorId && actor.permissions.has(MANAGE) ? input.instructorId : actor.id;
  const base = slugify(input.title);
  let slug = base;
  for (let i = 0; (await db.select({ id: t.courses.id }).from(t.courses).where(eq(t.courses.slug, slug)).limit(1)).length; i++) slug = `${base}-${randomUUID().slice(0, 4)}`;
  const id = `c-${randomUUID().slice(0, 8)}`;
  await db.transaction(async (tx) => {
    await tx.insert(t.courses).values({ id, slug, title: input.title.trim(), hue: hueOf(input.title), status: "draft", publishedAt: new Date(), stageId: input.stageId ?? null, categoryId: input.categoryId || null, pricePaise: input.pricePaise ?? 0 });
    await tx.insert(t.courseInstructors).values({ courseId: id, userId: instructor, position: 0 });
    await tx.insert(t.sections).values({ id: `sec-${randomUUID().slice(0, 8)}`, courseId: id, title: "Section 1", position: 0 });
    await recordAudit(tx, { actorId: actor.id, action: "course.created", entity: `Course ${id}`, detail: `Created draft “${input.title.trim()}”` });
  });
  return id;
}

export type CourseDetailsPatch = Partial<Pick<Course, "title" | "subtitle" | "description" | "outcomes" | "audience" | "prerequisites" | "faqs" | "type" | "level" | "language" | "stageId" | "categoryId" | "tools" | "instructorIds" | "pricePaise" | "compareAtPaise" | "saleEndsAt" | "accessDays" | "hue" | "slug" | "seoTitle" | "seoDescription">>;

export async function updateCourse(db: Db, actor: Actor, courseId: string, patch: CourseDetailsPatch) {
  const row = await editable(db, actor, courseId);
  const current = (await assembleCourses(db, [row]))[0];
  if (patch.instructorIds && !actor.permissions.has(MANAGE)) throw new AppError("forbidden", "A content manager changes a course's instructors.", 403);
  const next = { ...current, ...patch };
  const slugTaken = patch.slug !== undefined && (await db.select({ id: t.courses.id }).from(t.courses).where(and(eq(t.courses.slug, next.slug), sql`${t.courses.id} <> ${courseId}`)).limit(1)).length > 0;
  checkCourseDetails(next, { slugChanged: patch.slug !== undefined, slugTaken });
  await db.transaction(async (tx) => {
    const { instructorIds, ...cols } = patch;
    await tx.update(t.courses).set({
      ...(cols.title !== undefined && { title: cols.title.trim() }), ...(cols.subtitle !== undefined && { subtitle: cols.subtitle }), ...(cols.description !== undefined && { description: cols.description }),
      ...(cols.outcomes !== undefined && { outcomes: cols.outcomes }), ...(cols.audience !== undefined && { audience: cols.audience }), ...(cols.prerequisites !== undefined && { prerequisites: cols.prerequisites }), ...(cols.faqs !== undefined && { faqs: cols.faqs }),
      ...(cols.type !== undefined && { type: cols.type }), ...(cols.level !== undefined && { level: cols.level }), ...(cols.language !== undefined && { language: cols.language }),
      ...(cols.stageId !== undefined && { stageId: cols.stageId }), ...(cols.categoryId !== undefined && { categoryId: cols.categoryId || null }), ...(cols.tools !== undefined && { tools: cols.tools }),
      ...(cols.pricePaise !== undefined && { pricePaise: cols.pricePaise }), ...("compareAtPaise" in cols && { compareAtPaise: cols.compareAtPaise ?? null }), ...("saleEndsAt" in cols && { saleEndsAt: cols.saleEndsAt ? new Date(cols.saleEndsAt) : null }),
      ...("accessDays" in cols && { accessDays: cols.accessDays ?? null }), ...(cols.hue !== undefined && { hue: cols.hue }), ...(cols.slug !== undefined && { slug: cols.slug }),
      ...("seoTitle" in cols && { seoTitle: cols.seoTitle ?? null }), ...("seoDescription" in cols && { seoDescription: cols.seoDescription ?? null }), updatedAt: new Date(),
    }).where(eq(t.courses.id, courseId));
    if (instructorIds) {
      await tx.delete(t.courseInstructors).where(eq(t.courseInstructors.courseId, courseId));
      await tx.insert(t.courseInstructors).values(instructorIds.map((userId, position) => ({ courseId, userId, position })));
    }
  });
  invalidatePublic();
}

/**
 * Replaces the curriculum. Lessons are matched by id, so a lesson that is only renamed or moved keeps the learners' progress;
 * a lesson that is removed takes its progress, quiz attempts and submissions with it.
 */
export async function saveCurriculum(db: Db, actor: Actor, courseId: string, sections: Section[]) {
  await editable(db, actor, courseId);
  checkCurriculum(sections);
  const lessonIds = sections.flatMap((s) => s.lessons.map((l) => l.id));
  if (lessonIds.some((id) => !/^[\w-]{3,64}$/.test(id)) || sections.some((s) => !/^[\w-]{3,64}$/.test(s.id))) throw new AppError("bad_id", "A section or lesson has an invalid id.", 422);
  const clash = lessonIds.length ? await db.select({ id: t.lessons.id }).from(t.lessons).where(and(inArray(t.lessons.id, lessonIds), sql`${t.lessons.courseId} <> ${courseId}`)).limit(1) : [];
  const sectionClash = await db.select({ id: t.sections.id }).from(t.sections).where(and(inArray(t.sections.id, sections.map((s) => s.id)), sql`${t.sections.courseId} <> ${courseId}`)).limit(1);
  if (clash.length || sectionClash.length) throw new AppError("id_taken", "A lesson or section id belongs to another course.", 409);
  // Quiz and assignment ids come from the browser too; one that belongs to another course must never be taken over.
  const quizRefs = sections.flatMap((s) => s.lessons.flatMap((l) => (l.type === "quiz" && l.quizId ? [l.quizId] : [])));
  const assignmentRefs = sections.flatMap((s) => s.lessons.flatMap((l) => (l.type === "assignment" && l.assignmentId ? [l.assignmentId] : [])));
  const quizClash = quizRefs.length ? await db.select({ id: t.quizzes.id }).from(t.quizzes).where(and(inArray(t.quizzes.id, quizRefs), sql`${t.quizzes.courseId} <> ${courseId}`)).limit(1) : [];
  const assignmentClash = assignmentRefs.length ? await db.select({ id: t.assignments.id }).from(t.assignments).where(and(inArray(t.assignments.id, assignmentRefs), sql`${t.assignments.courseId} <> ${courseId}`)).limit(1) : [];
  if (quizClash.length || assignmentClash.length) throw new AppError("id_taken", "A quiz or assignment belongs to another course.", 409);

  await db.transaction(async (tx) => {
    const currentRows = await tx.select({ id: t.lessons.id, fileId: t.lessons.fileId, type: t.lessons.type }).from(t.lessons).where(eq(t.lessons.courseId, courseId));
    const current = currentRows.map((r) => r.id);
    const videos = current.length ? await tx.select().from(t.videos).where(and(eq(t.videos.ownerType, "lesson"), inArray(t.videos.ownerId, current))) : [];
    await tx.delete(t.sections).where(and(eq(t.sections.courseId, courseId), notInArray(t.sections.id, sections.map((s) => s.id)))); // cascades to their lessons
    for (const [si, s] of sections.entries()) {
      await tx.insert(t.sections).values({ id: s.id, courseId, title: s.title.trim(), position: si }).onConflictDoUpdate({ target: t.sections.id, set: { title: s.title.trim(), position: si } });
    }
    if (lessonIds.length) await tx.delete(t.lessons).where(and(eq(t.lessons.courseId, courseId), notInArray(t.lessons.id, lessonIds)));
    else await tx.delete(t.lessons).where(eq(t.lessons.courseId, courseId));
    for (const s of sections) {
      for (const [li, l] of s.lessons.entries()) {
        const quizId = l.type === "quiz" ? (l.quizId ?? `qz-${l.id}`) : null;
        const assignmentId = l.type === "assignment" ? (l.assignmentId ?? `as-${l.id}`) : null;
        const values = { sectionId: s.id, courseId, title: l.title.trim(), type: l.type, durationMin: Math.round(l.durationMin), isPreview: l.isPreview, dripDays: l.dripDays ?? null, body: l.body ?? null, url: l.url ?? null, quizId, assignmentId, liveSessionId: l.liveSessionId ?? null, resourceIds: l.resourceIds ?? [], videoName: l.videoName ?? null, position: li };
        await tx.insert(t.lessons).values({ id: l.id, ...values }).onConflictDoUpdate({ target: t.lessons.id, set: values });
        if (quizId) await tx.insert(t.quizzes).values({ id: quizId, courseId, lessonId: l.id, title: l.title.trim(), passPct: 60, questions: [] }).onConflictDoUpdate({ target: t.quizzes.id, set: { title: l.title.trim(), lessonId: l.id } });
        if (assignmentId) await tx.insert(t.assignments).values({ id: assignmentId, courseId, lessonId: l.id, title: l.title.trim(), brief: "Describe the task for your learners.", rubric: ["Clear and complete", "Reasons given"], maxMb: 10 }).onConflictDoUpdate({ target: t.assignments.id, set: { title: l.title.trim(), lessonId: l.id } });
      }
    }
    const quizIds = sections.flatMap((s) => s.lessons.filter((l) => l.type === "quiz").map((l) => l.quizId ?? `qz-${l.id}`));
    const assignmentIds = sections.flatMap((s) => s.lessons.filter((l) => l.type === "assignment").map((l) => l.assignmentId ?? `as-${l.id}`));
    await tx.delete(t.quizzes).where(quizIds.length ? and(eq(t.quizzes.courseId, courseId), notInArray(t.quizzes.id, quizIds)) : eq(t.quizzes.courseId, courseId));
    await tx.delete(t.assignments).where(assignmentIds.length ? and(eq(t.assignments.courseId, courseId), notInArray(t.assignments.id, assignmentIds)) : eq(t.assignments.courseId, courseId));
    // A removed lesson's file, or one that is no longer a PDF or file lesson, is deleted with it.
    const fileLessons = new Set(sections.flatMap((s) => s.lessons.filter((l) => l.type === "pdf" || l.type === "file").map((l) => l.id)));
    const dropFiles = currentRows.filter((r) => r.fileId && !fileLessons.has(r.id)).map((r) => r.fileId!);
    if (dropFiles.length) {
      await tx.update(t.lessons).set({ fileId: null, fileName: null }).where(inArray(t.lessons.fileId, dropFiles));
      await tx.delete(t.files).where(inArray(t.files.id, dropFiles));
    }
    // Videos belong to the server: a removed lesson (or one that is no longer a video) loses its video on Mux, and a ready
    // video keeps its own file name and length whatever the browser sent.
    const videoLessons = new Set(sections.flatMap((s) => s.lessons.filter((l) => l.type === "video").map((l) => l.id)));
    for (const v of videos) {
      if (!videoLessons.has(v.ownerId)) {
        await tx.delete(t.videos).where(eq(t.videos.id, v.id));
        if (v.assetId) await enqueue(tx, "video.delete", { assetId: v.assetId }, new Date());
      } else if (v.status === "ready") {
        await tx.update(t.lessons).set({ muxAssetId: v.assetId, videoName: v.fileName, ...(v.durationSec ? { durationMin: Math.max(1, Math.round(v.durationSec / 60)) } : {}) }).where(eq(t.lessons.id, v.ownerId));
      }
    }
    await tx.update(t.courses).set({ updatedAt: new Date() }).where(eq(t.courses.id, courseId));
  });
  invalidatePublic();
}

export type { CourseAction } from "~/lib/courseLifecycle";

const quizzesOf = async (db: Db, courseId: string): Promise<Quiz[]> =>
  (await db.select().from(t.quizzes).where(eq(t.quizzes.courseId, courseId))).map((q) => ({ id: q.id, courseId, lessonId: q.lessonId, title: q.title, passPct: q.passPct, questions: q.questions as Quiz["questions"] }));

const NOTIFY: Partial<Record<CourseAction, string>> = { approve: "Your course was published", reject: "Your course needs changes", publish: "Your course was published", unpublish: "Your course was unlisted", archive: "Your course was archived" };

/**
 * Moves a course through its lifecycle (`src/lib/courseLifecycle.ts`): the course team submits or withdraws,
 * a content manager approves, sends back, publishes directly, unlists, archives or restores (FR-INS-09).
 */
export async function setCourseStatus(db: Db, actor: Actor, courseId: string, action: CourseAction, note?: string) {
  const row = await editable(db, actor, courseId); // a manager passes; an instructor only for their own course
  const [course] = await assembleCourses(db, [row]);
  const who = { manage: actor.permissions.has(MANAGE), team: course.instructorIds.includes(actor.id) };
  const problems = needsReadiness(action) ? courseReadiness({ quizzes: await quizzesOf(db, courseId) }, course).problems : [];
  checkCourseAction(row.status, action, who, { note, problems });
  const status = nextStatus(action);
  const goesLive = status === "published";
  await db.transaction(async (tx) => {
    // Only one change wins if two people press at once: the update applies only while the status is still the one checked.
    const done = await tx.update(t.courses).set({
      status, updatedAt: new Date(),
      ...(goesLive && { publishedAt: new Date(), reviewNote: null }), ...(action === "submit" && { reviewNote: null }), ...(action === "reject" && { reviewNote: note?.trim() }),
    }).where(and(eq(t.courses.id, courseId), eq(t.courses.status, row.status))).returning({ id: t.courses.id });
    if (!done.length) throw new AppError("conflict", "Someone else changed this course just now. Reload and try again.", 409);
    await recordAudit(tx, { actorId: actor.id, action: `course.${action}`, entity: `Course ${courseId}`, detail: `${row.title}${note ? `: ${note}` : ""}` });
    const title = NOTIFY[action];
    const others = course.instructorIds.filter((id) => id !== actor.id);
    if (title && others.length) {
      await tx.insert(t.notifications).values(others.map((userId) => ({ userId, category: "learning", title, body: action === "reject" ? (note ?? "") : row.title, href: `/studio/courses/${courseId}` })));
    }
  });
  invalidatePublic();
}

/** Deletes a draft (or, for a manager, an archived course) that nobody has joined, bought or bundled. Its videos and files go too. */
export async function deleteCourse(db: Db, actor: Actor, courseId: string) {
  const row = await editable(db, actor, courseId);
  const team = (await instructorIdsOf(db, courseId)).includes(actor.id);
  const count = async (q: Promise<{ n: number }[]>) => (await q)[0]?.n ?? 0;
  const n = sql<number>`count(*)::int`;
  const uses = {
    enrolments: await count(db.select({ n }).from(t.enrolments).where(eq(t.enrolments.courseId, courseId))),
    orders: await count(db.select({ n }).from(t.orderItems).where(and(eq(t.orderItems.type, "course"), eq(t.orderItems.refId, courseId)))),
    certificates: await count(db.select({ n }).from(t.certificates).where(eq(t.certificates.courseId, courseId))),
    bundles: await count(db.select({ n }).from(t.bundleCourses).where(eq(t.bundleCourses.courseId, courseId))),
  };
  checkCourseDelete(row.status, { manage: actor.permissions.has(MANAGE), team }, uses);
  await db.transaction(async (tx) => {
    const lessonRows = await tx.select({ id: t.lessons.id, fileId: t.lessons.fileId }).from(t.lessons).where(eq(t.lessons.courseId, courseId));
    const lessonIds = lessonRows.map((l) => l.id);
    const videos = lessonIds.length ? await tx.select().from(t.videos).where(and(eq(t.videos.ownerType, "lesson"), inArray(t.videos.ownerId, lessonIds))) : [];
    for (const v of videos) {
      await tx.delete(t.videos).where(eq(t.videos.id, v.id));
      if (v.assetId) await enqueue(tx, "video.delete", { assetId: v.assetId }, new Date());
    }
    await tx.update(t.resources).set({ courseId: null }).where(eq(t.resources.courseId, courseId));
    await tx.delete(t.courses).where(eq(t.courses.id, courseId)); // cascades to instructors, sections, lessons, quizzes, assignments, reviews, announcements
    const files = lessonRows.flatMap((l) => (l.fileId ? [l.fileId] : []));
    if (files.length) await tx.delete(t.files).where(inArray(t.files.id, files));
    await recordAudit(tx, { actorId: actor.id, action: "course.deleted", entity: `Course ${courseId}`, detail: `Deleted “${row.title}”` });
  });
  invalidatePublic();
}

/**
 * Copies a course as a new draft: details, pricing, sections, lessons, quizzes and assignments.
 * Videos and lesson files are not copied (they belong to one lesson); the copy lists them as missing.
 */
export async function duplicateCourse(db: Db, actor: Actor, courseId: string): Promise<string> {
  const row = await editable(db, actor, courseId);
  const [course] = await assembleCourses(db, [row]);
  const quizzes = await quizzesOf(db, courseId);
  const assignments = await db.select().from(t.assignments).where(eq(t.assignments.courseId, courseId));
  const title = `Copy of ${row.title}`.slice(0, 200);
  const id = `c-${randomUUID().slice(0, 8)}`;
  const base = slugify(title);
  let slug = base;
  for (let i = 0; (await db.select({ id: t.courses.id }).from(t.courses).where(eq(t.courses.slug, slug)).limit(1)).length; i++) slug = `${base}-${randomUUID().slice(0, 4)}`;
  const short = () => randomUUID().slice(0, 8);
  await db.transaction(async (tx) => {
    await tx.insert(t.courses).values({
      id, slug, title, subtitle: row.subtitle, description: row.description, outcomes: row.outcomes, audience: row.audience, prerequisites: row.prerequisites, faqs: row.faqs,
      type: row.type, level: row.level, language: row.language, stageId: row.stageId, categoryId: row.categoryId, tools: row.tools, pricePaise: row.pricePaise, gstRateBp: row.gstRateBp,
      accessDays: row.accessDays, hue: row.hue, cohort: row.cohort, sequential: row.sequential, status: "draft", publishedAt: new Date(),
    });
    await tx.insert(t.courseInstructors).values(course.instructorIds.map((userId, position) => ({ courseId: id, userId, position })));
    for (const [si, s] of course.sections.entries()) {
      const sectionId = `sec-${short()}`;
      await tx.insert(t.sections).values({ id: sectionId, courseId: id, title: s.title, position: si });
      for (const [li, l] of s.lessons.entries()) {
        const lessonId = `ls-${short()}`;
        const quiz = l.type === "quiz" ? quizzes.find((q) => q.id === l.quizId) : undefined;
        const assignment = l.type === "assignment" ? assignments.find((a) => a.id === l.assignmentId) : undefined;
        const quizId = l.type === "quiz" ? `qz-${lessonId}` : null;
        const assignmentId = l.type === "assignment" ? `as-${lessonId}` : null;
        await tx.insert(t.lessons).values({ id: lessonId, sectionId, courseId: id, title: l.title, type: l.type, durationMin: Math.round(l.durationMin), isPreview: l.isPreview, dripDays: l.dripDays ?? null, body: l.body ?? null, url: l.url ?? null, quizId, assignmentId, resourceIds: l.resourceIds ?? [], position: li });
        if (quizId) await tx.insert(t.quizzes).values({ id: quizId, courseId: id, lessonId, title: l.title, passPct: quiz?.passPct ?? 60, questions: quiz?.questions ?? [] });
        if (assignmentId) await tx.insert(t.assignments).values({ id: assignmentId, courseId: id, lessonId, title: l.title, brief: assignment?.brief ?? "Describe the task for your learners.", rubric: assignment?.rubric ?? ["Clear and complete"], maxMb: assignment?.maxMb ?? 10 });
      }
    }
    await recordAudit(tx, { actorId: actor.id, action: "course.created", entity: `Course ${id}`, detail: `Copied from “${row.title}” (${courseId})` });
  });
  return id;
}

export async function saveQuiz(db: Db, actor: Actor, quiz: Quiz) {
  await editable(db, actor, quiz.courseId);
  checkQuiz(quiz);
  const [existing] = await db.select({ id: t.quizzes.id }).from(t.quizzes).where(and(eq(t.quizzes.id, quiz.id), eq(t.quizzes.courseId, quiz.courseId)));
  if (!existing) throw new AppError("not_found", "Quiz not found.", 404);
  await db.update(t.quizzes).set({ passPct: quiz.passPct, questions: quiz.questions }).where(eq(t.quizzes.id, quiz.id));
}

export async function saveAssignment(db: Db, actor: Actor, a: Assignment) {
  await editable(db, actor, a.courseId);
  checkAssignment(a);
  const [existing] = await db.select({ id: t.assignments.id }).from(t.assignments).where(and(eq(t.assignments.id, a.id), eq(t.assignments.courseId, a.courseId)));
  if (!existing) throw new AppError("not_found", "Assignment not found.", 404);
  await db.update(t.assignments).set({ brief: a.brief, rubric: a.rubric.filter((r) => r.trim()), maxMb: a.maxMb }).where(eq(t.assignments.id, a.id));
}
