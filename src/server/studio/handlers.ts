import { z } from "zod";

import { COURSE_ACTIONS, type CourseAction } from "~/lib/courseLifecycle";
import { route, type Ctx } from "../api";
import * as studio from "./courses";
import * as grading from "./grading";

const id = z.string().regex(/^[\w-]{3,64}$/);
const text = (max: number) => z.string().max(max);
const lesson = z.object({
  id, title: text(200), type: z.enum(["video", "text", "pdf", "file", "quiz", "assignment", "live", "link"]), durationMin: z.number().min(0).max(600), isPreview: z.boolean(),
  dripDays: z.number().int().min(0).max(3650).optional(), body: text(20000).optional(), url: text(500).optional(), quizId: id.optional(), assignmentId: id.optional(),
  liveSessionId: z.string().max(64).optional(), resourceIds: z.array(z.string().max(64)).max(20).optional(), youtubeId: z.string().regex(/^[A-Za-z0-9_-]{11}$/, "That is not a YouTube video link.").optional(),
});
const sections = z.object({ sections: z.array(z.object({ id, title: text(200), lessons: z.array(lesson).max(200) })).max(50) });
const patch = z.object({
  title: text(200), subtitle: text(300), description: text(10000), outcomes: z.array(text(300)).max(30), audience: z.array(text(300)).max(30), prerequisites: z.array(text(300)).max(30),
  faqs: z.array(z.object({ q: text(300), a: text(2000) })).max(30), type: z.enum(["self_paced", "cohort", "workshop", "hybrid"]), level: z.enum(["beginner", "intermediate", "advanced"]), language: text(40),
  stageId: z.number().int().min(0).max(7), categoryId: text(64), tools: z.array(text(60)).max(30), instructorIds: z.array(z.string().max(64)).min(1).max(10),
  pricePaise: z.number().int().min(0).max(100_000_000), compareAtPaise: z.number().int().min(0).max(100_000_000).nullable(), saleEndsAt: z.string().max(40).nullable(), accessDays: z.number().int().min(1).max(3650).nullable(),
  hue: z.number().int().min(0).max(360), slug: text(80), seoTitle: text(200).nullable(), seoDescription: text(500).nullable(),
}).partial();
const question = z.object({ id: z.string().max(100), type: z.enum(["single", "multi", "true_false"]), text: text(2000), options: z.array(z.object({ id: z.string().max(120), text: text(500) })).max(10), correct: z.array(z.string().max(120)).max(10), explanation: text(2000) });

const actor = (c: Ctx<unknown>) => ({ id: c.user!.id, permissions: c.user!.permissions });
const PERM = ["course.manage_own", "course.manage"];
const GRADE = ["assignment.grade"];
const nullToUndefined = <T extends Record<string, unknown>>(o: T) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v === null ? undefined : v])) as T;

export const studioHandlers = {
  list: route({ permission: PERM }, async (c) => studio.listStudioCourses(c.db, actor(c))),
  create: route({ permission: PERM, body: z.object({ title: text(200), instructorId: z.string().max(64).optional(), stageId: z.number().int().min(0).max(7).optional(), categoryId: text(64).optional(), pricePaise: z.number().int().min(0).max(100_000_000).optional() }) }, async (c) => ({ id: await studio.createCourse(c.db, actor(c), c.body) })),
  update: route({ permission: PERM, body: patch }, async (c) => { await studio.updateCourse(c.db, actor(c), c.params.id, nullToUndefined(c.body) as studio.CourseDetailsPatch); return { ok: true }; }),
  curriculum: route({ permission: PERM, body: sections }, async (c) => { await studio.saveCurriculum(c.db, actor(c), c.params.id, c.body.sections); return { ok: true }; }),
  status: route({ permission: PERM, body: z.object({ action: z.enum(COURSE_ACTIONS as [CourseAction, ...CourseAction[]]), note: text(1000).optional() }) }, async (c) => { await studio.setCourseStatus(c.db, actor(c), c.params.id, c.body.action, c.body.note); return { ok: true }; }),
  remove: route({ permission: PERM }, async (c) => { await studio.deleteCourse(c.db, actor(c), c.params.id); return { ok: true }; }),
  duplicate: route({ permission: PERM }, async (c) => ({ id: await studio.duplicateCourse(c.db, actor(c), c.params.id) })),
  quiz: route({ permission: PERM, body: z.object({ courseId: id, lessonId: z.string().max(64), title: text(200), passPct: z.number().int(), questions: z.array(question).max(200) }) }, async (c) => { await studio.saveQuiz(c.db, actor(c), { id: c.params.id, ...c.body }); return { ok: true }; }),
  assignment: route({ permission: PERM, body: z.object({ courseId: id, lessonId: z.string().max(64), title: text(200), brief: text(10000), rubric: z.array(text(300)).max(20), maxMb: z.number().int() }) }, async (c) => { await studio.saveAssignment(c.db, actor(c), { id: c.params.id, ...c.body }); return { ok: true }; }),
  grading: route({ permission: GRADE }, async (c) => grading.gradingData(c.db, actor(c))),
  grade: route({ permission: GRADE, body: z.object({ scores: z.array(z.number().int()).max(20), feedback: text(5000), outcome: z.enum(["graded", "revision"]) }) }, async (c) => { await grading.gradeSubmission(c.db, actor(c), c.params.id, c.body); return { ok: true }; }),
  announce: route({ permission: PERM, body: z.object({ title: text(200), body: text(5000) }) }, async (c) => { await grading.postAnnouncement(c.db, actor(c), { courseId: c.params.id, ...c.body }); return { ok: true }; }),
};
