import { and, eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createSeedState } from "~/data/seed";
import { ROLE_PERMISSIONS } from "~/data/roles";
import { createSession } from "../auth/sessions";
import { getPublicSnapshot, invalidatePublic } from "../catalogue/cache";
import { type Db, setDatabase } from "../db/client";
import * as t from "../db/schema";
import { createTestDb } from "../db/testing";
import { seedDatabase } from "../seed";
import { createCourse, deleteCourse, duplicateCourse, listStudioCourses, saveAssignment, saveCurriculum, saveQuiz, setCourseStatus, updateCourse, type Actor } from "./courses";
import { studioHandlers } from "./handlers";

let db: Db;
let close: () => Promise<void>;
const state = createSeedState();
const actor = (id: string): Actor => ({ id, permissions: new Set(state.users.find((u) => u.id === id)!.roles.flatMap((r) => ROLE_PERMISSIONS[r])) });
const ananya = () => actor("u-ananya");
const vikram = () => actor("u-vikram");
const content = () => actor("u-content");
const YT = "aBc_123-xYz";
const lesson = (id: string, extra: Record<string, unknown> = {}) => ({ id, title: `Lesson ${id}`, type: "video" as const, durationMin: 8, isPreview: false, youtubeId: YT, ...extra });

beforeAll(async () => {
  ({ db, close } = await createTestDb());
  await seedDatabase(db, state);
  setDatabase(db);
}, 120000);
afterAll(async () => { setDatabase(undefined); await close(); });

describe("permissions", () => {
  it("shows each instructor only their own courses, and managers all of them", async () => {
    const mine = await listStudioCourses(db, vikram());
    expect(mine.courses.length).toBeGreaterThan(0);
    expect(mine.courses.every((c) => c.instructorIds.includes("u-vikram"))).toBe(true);
    expect((await listStudioCourses(db, content())).courses).toHaveLength(state.courses.length);
    expect((await listStudioCourses(db, content())).courses.some((c) => c.status === "draft")).toBe(true); // drafts are visible in the studio
    await expect(listStudioCourses(db, actor("u-priya"))).rejects.toMatchObject({ code: "forbidden" });
  });
  it("lets an instructor edit only their own courses, and only managers change instructors", async () => {
    await expect(updateCourse(db, vikram(), "c01", { subtitle: "hijack" })).rejects.toMatchObject({ code: "forbidden" });
    await updateCourse(db, vikram(), "c12", { subtitle: "Updated by Vikram" });
    await expect(updateCourse(db, vikram(), "c12", { instructorIds: ["u-vikram", "u-meena"] })).rejects.toMatchObject({ code: "forbidden" });
    await updateCourse(db, content(), "c12", { instructorIds: ["u-vikram", "u-meena"] });
    expect((await listStudioCourses(db, actor("u-meena"))).courses.map((c) => c.id)).toContain("c12");
  });
});

describe("authoring", () => {
  it("creates a draft that is not public, with a unique web address", async () => {
    const id = await createCourse(db, ananya(), { title: "Writing a Literature Review & Identifying Research Gaps" }); // same title as an existing course
    const [row] = await db.select().from(t.courses).where(eq(t.courses.id, id));
    expect(row.status).toBe("draft");
    expect(row.slug).not.toBe("writing-a-literature-review-identifying-research-gaps".slice(0, 0) + state.courses.find((c) => c.id === "c05")!.slug);
    invalidatePublic();
    expect((await getPublicSnapshot(db)).body).not.toContain(id);
    await expect(createCourse(db, ananya(), { title: "Hi" })).rejects.toMatchObject({ code: "title_required" });
  });
  it("checks details with the same rules as the browser", async () => {
    const id = await createCourse(db, ananya(), { title: "Mixed Methods in Practice" });
    await expect(updateCourse(db, ananya(), id, { pricePaise: -1 })).rejects.toMatchObject({ code: "bad_price" });
    await expect(updateCourse(db, ananya(), id, { pricePaise: 100000, compareAtPaise: 90000 })).rejects.toMatchObject({ code: "bad_compare" });
    await expect(updateCourse(db, ananya(), id, { slug: state.courses[2].slug })).rejects.toMatchObject({ code: "slug_taken" });
    await updateCourse(db, ananya(), id, { pricePaise: 149900, compareAtPaise: 199900, seoTitle: "Mixed methods" });
    const c = (await listStudioCourses(db, ananya())).courses.find((x) => x.id === id)!;
    expect(c).toMatchObject({ pricePaise: 149900, compareAtPaise: 199900, seoTitle: "Mixed methods" });
  });
  it("saves the curriculum by lesson id, so moved lessons keep progress and removed ones go", async () => {
    const original = state.courses.find((c) => c.id === "c04")!; // Priya has progress here
    const [first, ...rest] = original.sections;
    const moved = first.lessons[0];
    const progressBefore = await db.select().from(t.lessonProgress).where(and(eq(t.lessonProgress.lessonId, moved.id), eq(t.lessonProgress.userId, "u-priya")));
    expect(progressBefore).toHaveLength(1);
    const newSections = [{ ...rest[0], lessons: [moved, ...rest[0].lessons] }, { ...first, title: "Renamed first section", lessons: first.lessons.slice(2) }, ...rest.slice(1)];
    await saveCurriculum(db, content(), "c04", newSections);
    const after = (await listStudioCourses(db, content())).courses.find((c) => c.id === "c04")!;
    expect(after.sections[0].lessons[0].id).toBe(moved.id);
    expect(after.sections[1].title).toBe("Renamed first section");
    expect(await db.select().from(t.lessonProgress).where(and(eq(t.lessonProgress.lessonId, moved.id), eq(t.lessonProgress.userId, "u-priya")))).toHaveLength(1);
    expect(await db.select().from(t.lessons).where(eq(t.lessons.id, first.lessons[1].id))).toHaveLength(0); // removed
  });
  it("creates content for quiz and assignment lessons, saves them, and removes them with the lesson", async () => {
    const id = await createCourse(db, ananya(), { title: "Quiz Holder Course" });
    await saveCurriculum(db, ananya(), id, [{ id: `sec-${id}`, title: "Start", lessons: [lesson(`q-${id}`, { type: "quiz", youtubeId: undefined }), lesson(`a-${id}`, { type: "assignment", youtubeId: undefined })] }]);
    const { quizzes, assignments } = await listStudioCourses(db, ananya());
    const quiz = quizzes.find((q) => q.courseId === id)!;
    expect(quiz).toMatchObject({ lessonId: `q-${id}`, questions: [] });
    await expect(saveQuiz(db, ananya(), { ...quiz, passPct: 0 })).rejects.toMatchObject({ code: "pass_mark" });
    await saveQuiz(db, ananya(), { ...quiz, passPct: 70, questions: [{ id: "q1", type: "single", text: "What is N?", options: [{ id: "o1", text: "Size" }, { id: "o2", text: "Mean" }], correct: ["o1"], explanation: "N is the count." }] });
    expect((await listStudioCourses(db, ananya())).quizzes.find((q) => q.id === quiz.id)).toMatchObject({ passPct: 70 });
    const a = assignments.find((x) => x.courseId === id)!;
    await expect(saveAssignment(db, ananya(), { ...a, brief: "short" })).rejects.toMatchObject({ code: "brief" });
    await saveCurriculum(db, ananya(), id, [{ id: `sec-${id}`, title: "Start", lessons: [lesson(`v-${id}`)] }]);
    expect((await listStudioCourses(db, ananya())).quizzes.some((q) => q.courseId === id)).toBe(false);
  });
  it("refuses a lesson id that belongs to another course", async () => {
    const id = await createCourse(db, ananya(), { title: "Id Clash Course" });
    const someoneElses = state.courses.find((c) => c.id === "c05")!.sections[0].lessons[0].id;
    await expect(saveCurriculum(db, ananya(), id, [{ id: `sec-${id}`, title: "Section one", lessons: [lesson(someoneElses)] }])).rejects.toMatchObject({ code: "id_taken" });
  });
  it("refuses a quiz or assignment id that belongs to another course, and leaves it untouched", async () => {
    const id = await createCourse(db, ananya(), { title: "Quiz Grab Course" });
    const [otherQuiz] = await db.select().from(t.quizzes).where(sql`${t.quizzes.courseId} <> ${id}`).limit(1);
    const [otherAssignment] = await db.select().from(t.assignments).where(sql`${t.assignments.courseId} <> ${id}`).limit(1);
    await expect(saveCurriculum(db, ananya(), id, [{ id: `sec-${id}`, title: "Start", lessons: [lesson(`q-${id}`, { type: "quiz", youtubeId: undefined, quizId: otherQuiz.id })] }])).rejects.toMatchObject({ code: "id_taken" });
    await expect(saveCurriculum(db, ananya(), id, [{ id: `sec-${id}`, title: "Start", lessons: [lesson(`a-${id}`, { type: "assignment", youtubeId: undefined, assignmentId: otherAssignment.id })] }])).rejects.toMatchObject({ code: "id_taken" });
    expect((await db.select().from(t.quizzes).where(eq(t.quizzes.id, otherQuiz.id)))[0].lessonId).toBe(otherQuiz.lessonId);
    expect((await db.select().from(t.assignments).where(eq(t.assignments.id, otherAssignment.id)))[0].lessonId).toBe(otherAssignment.lessonId);
  });
});

describe("review and publishing", () => {
  it("submits, sends back, resubmits and publishes, with notifications and the public catalogue updated at once", async () => {
    const id = await createCourse(db, ananya(), { title: "Grounded Theory Basics" });
    await expect(setCourseStatus(db, ananya(), id, "submit")).rejects.toMatchObject({ code: "not_ready" });
    await saveCurriculum(db, ananya(), id, [{ id: `sec-${id}`, title: "Start", lessons: [lesson(`l1-${id}`, { isPreview: true }), lesson(`l2-${id}`), lesson(`l3-${id}`)] }]);
    await updateCourse(db, ananya(), id, { description: "A short practical course that walks you through grounded theory, coding and memoing with real data.", outcomes: ["Code interviews"] });
    await setCourseStatus(db, ananya(), id, "submit");
    await expect(setCourseStatus(db, ananya(), id, "approve")).rejects.toMatchObject({ code: "forbidden" });
    await expect(setCourseStatus(db, content(), id, "reject", "no")).rejects.toMatchObject({ code: "note_required" });
    await setCourseStatus(db, content(), id, "reject", "Add a free preview with sound.");
    expect((await db.select().from(t.courses).where(eq(t.courses.id, id)))[0]).toMatchObject({ status: "draft", reviewNote: "Add a free preview with sound." });
    await setCourseStatus(db, ananya(), id, "submit");
    await getPublicSnapshot(db); // warm the cache
    await setCourseStatus(db, content(), id, "approve");
    expect((await getPublicSnapshot(db)).body).toContain(id); // no waiting for the cache to expire
    const notes = await db.select().from(t.notifications).where(eq(t.notifications.userId, "u-ananya"));
    expect(notes.map((n) => n.title)).toEqual(expect.arrayContaining(["Your course needs changes", "Your course was published"]));
    const audit = await db.select().from(t.auditLog).where(eq(t.auditLog.entity, `Course ${id}`));
    expect(audit.map((a) => a.action)).toEqual(expect.arrayContaining(["course.created", "course.submit", "course.reject", "course.approve"]));
    expect(JSON.parse((await getPublicSnapshot(db)).body).courses.find((c: { id: string }) => c.id === id).reviewNote).toBeUndefined();
  });
});

/** A draft that meets every readiness rule. */
async function readyCourse(who: Actor, title: string) {
  const id = await createCourse(db, who, { title });
  await saveCurriculum(db, who, id, [{ id: `sec-${id}`, title: "Start", lessons: [lesson(`l1-${id}`, { isPreview: true }), lesson(`l2-${id}`), lesson(`l3-${id}`)] }]);
  await updateCourse(db, who, id, { description: "A short practical course that walks you through the method step by step with real examples.", outcomes: ["Do the thing"] });
  return id;
}
const statusOf = async (id: string) => (await db.select().from(t.courses).where(eq(t.courses.id, id)))[0]?.status;

describe("lifecycle", () => {
  it("lets a content manager publish a draft directly, but only when it is ready", async () => {
    const rough = await createCourse(db, content(), { title: "Unfinished Manager Course" });
    await expect(setCourseStatus(db, content(), rough, "publish")).rejects.toMatchObject({ code: "not_ready" });
    const id = await readyCourse(content(), "Manager Direct Publish");
    await setCourseStatus(db, content(), id, "publish");
    expect(await statusOf(id)).toBe("published");
    invalidatePublic();
    expect((await getPublicSnapshot(db)).body).toContain(id);
  });
  it("keeps instructors on the review path: no direct publish, and they can take a submission back", async () => {
    const id = await readyCourse(ananya(), "Instructor Review Path");
    await expect(setCourseStatus(db, ananya(), id, "publish")).rejects.toMatchObject({ code: "forbidden" });
    await setCourseStatus(db, ananya(), id, "submit");
    await setCourseStatus(db, ananya(), id, "withdraw");
    expect(await statusOf(id)).toBe("draft");
    await expect(setCourseStatus(db, ananya(), id, "withdraw")).rejects.toMatchObject({ code: "bad_state" });
  });
  it("needs a YouTube link on every video lesson before it can go live", async () => {
    const id = await readyCourse(content(), "Missing Video Link");
    await saveCurriculum(db, content(), id, [{ id: `sec-${id}`, title: "Start", lessons: [lesson(`v1-${id}`, { isPreview: true }), lesson(`v2-${id}`), lesson(`v3-${id}`, { youtubeId: undefined })] }]);
    await expect(setCourseStatus(db, content(), id, "publish")).rejects.toMatchObject({ code: "not_ready", message: expect.stringContaining("YouTube link") });
  });
  it("refuses to approve a course that stopped being ready while in review", async () => {
    const id = await readyCourse(ananya(), "Broken While In Review");
    await setCourseStatus(db, ananya(), id, "submit");
    await saveCurriculum(db, ananya(), id, [{ id: `sec-${id}`, title: "Start", lessons: [lesson(`only-${id}`, { isPreview: true })] }]);
    await expect(setCourseStatus(db, content(), id, "approve")).rejects.toMatchObject({ code: "not_ready" });
  });
  it("unlists and republishes, archives and restores, with no dead ends", async () => {
    const id = await readyCourse(content(), "Round Trip Course");
    await setCourseStatus(db, content(), id, "publish");
    await setCourseStatus(db, content(), id, "unpublish");
    expect(await statusOf(id)).toBe("unlisted");
    await setCourseStatus(db, content(), id, "publish");
    expect(await statusOf(id)).toBe("published");
    await setCourseStatus(db, content(), id, "archive");
    await expect(setCourseStatus(db, content(), id, "archive")).rejects.toMatchObject({ code: "bad_state" });
    await expect(setCourseStatus(db, ananya(), id, "restore")).rejects.toMatchObject({ code: "forbidden" });
    await setCourseStatus(db, content(), id, "restore");
    expect(await statusOf(id)).toBe("draft");
    const audit = await db.select().from(t.auditLog).where(eq(t.auditLog.entity, `Course ${id}`));
    expect(audit.map((a) => a.action)).toEqual(expect.arrayContaining(["course.publish", "course.unpublish", "course.archive", "course.restore"]));
  });
  it("tells the instructor when a manager changes their course, but not the person who did it", async () => {
    const id = await readyCourse(ananya(), "Notify The Team");
    await setCourseStatus(db, content(), id, "publish");
    const ananyaNotes = await db.select().from(t.notifications).where(and(eq(t.notifications.userId, "u-ananya"), eq(t.notifications.href, `/studio/courses/${id}`)));
    expect(ananyaNotes.map((n) => n.title)).toContain("Your course was published");
    expect(await db.select().from(t.notifications).where(and(eq(t.notifications.userId, "u-content"), eq(t.notifications.href, `/studio/courses/${id}`)))).toHaveLength(0);
  });
});

describe("delete and duplicate", () => {
  it("deletes an unused draft with its lessons and quizzes", async () => {
    const id = await createCourse(db, ananya(), { title: "Throwaway Draft" });
    await saveCurriculum(db, ananya(), id, [{ id: `sec-${id}`, title: "Start", lessons: [lesson(`q-${id}`, { type: "quiz", youtubeId: undefined })] }]);
    await expect(deleteCourse(db, vikram(), id)).rejects.toMatchObject({ code: "forbidden" });
    await deleteCourse(db, ananya(), id);
    expect(await db.select().from(t.courses).where(eq(t.courses.id, id))).toHaveLength(0);
    expect(await db.select().from(t.lessons).where(eq(t.lessons.courseId, id))).toHaveLength(0);
    expect(await db.select().from(t.quizzes).where(eq(t.quizzes.courseId, id))).toHaveLength(0);
    expect((await db.select().from(t.auditLog).where(eq(t.auditLog.entity, `Course ${id}`))).map((a) => a.action)).toContain("course.deleted");
  });
  it("refuses to delete a live course, or any course with learners", async () => {
    const live = state.courses.find((c) => c.status === "published" && state.enrolments.some((e) => e.courseId === c.id))!;
    await expect(deleteCourse(db, content(), live.id)).rejects.toMatchObject({ code: "bad_state" });
    await setCourseStatus(db, content(), live.id, "archive");
    await expect(deleteCourse(db, content(), live.id)).rejects.toMatchObject({ code: "in_use" });
  });
  it("lets only a manager delete an archived course", async () => {
    const id = await createCourse(db, ananya(), { title: "Archived Then Deleted" });
    await setCourseStatus(db, content(), id, "archive");
    await expect(deleteCourse(db, ananya(), id)).rejects.toMatchObject({ code: "bad_state" });
    await deleteCourse(db, content(), id);
    expect(await statusOf(id)).toBeUndefined();
  });
  it("duplicates a course as a draft with new ids, copied quizzes and the same YouTube links", async () => {
    const id = await readyCourse(ananya(), "Original For Copying");
    const c = (await listStudioCourses(db, ananya())).courses.find((x) => x.id === id)!;
    await saveCurriculum(db, ananya(), id, [{ ...c.sections[0], lessons: [...c.sections[0].lessons, lesson(`q-${id}`, { type: "quiz", youtubeId: undefined })] }]);
    const quiz = (await listStudioCourses(db, ananya())).quizzes.find((q) => q.courseId === id)!;
    await saveQuiz(db, ananya(), { ...quiz, questions: [{ id: "q1", type: "single", text: "Pick one", options: [{ id: "a", text: "A" }, { id: "b", text: "B" }], correct: ["a"], explanation: "" }] });
    await setCourseStatus(db, ananya(), id, "submit");
    const copyId = await duplicateCourse(db, ananya(), id);
    const all = await listStudioCourses(db, ananya());
    const copy = all.courses.find((x) => x.id === copyId)!;
    expect(copy).toMatchObject({ title: "Copy of Original For Copying", status: "draft", instructorIds: ["u-ananya"] });
    expect(copy.slug).not.toBe(c.slug);
    const lessons = copy.sections.flatMap((s) => s.lessons);
    expect(lessons).toHaveLength(4);
    expect(lessons.every((l) => !l.id.includes(id))).toBe(true);
    expect(lessons.filter((l) => l.type === "video").every((l) => l.youtubeId === YT)).toBe(true);
    expect(all.quizzes.find((q) => q.courseId === copyId)?.questions).toHaveLength(1);
    await expect(duplicateCourse(db, vikram(), id)).rejects.toMatchObject({ code: "forbidden" });
  });
  it("creates a course with its stage, category and price from the start", async () => {
    const id = await createCourse(db, content(), { title: "Created With Details", stageId: 3, categoryId: state.categories[1].id, pricePaise: 99900, instructorId: "u-vikram" });
    const c = (await listStudioCourses(db, content())).courses.find((x) => x.id === id)!;
    expect(c).toMatchObject({ stageId: 3, categoryId: state.categories[1].id, pricePaise: 99900, instructorIds: ["u-vikram"] });
    await expect(createCourse(db, content(), { title: "Bad Stage Course", stageId: 99 })).rejects.toMatchObject({ code: "bad_stage" });
    await expect(createCourse(db, content(), { title: "Bad Price Course", pricePaise: -5 })).rejects.toMatchObject({ code: "bad_price" });
  });
});

describe("over HTTP", () => {
  it("needs the studio permission and a CSRF token", async () => {
    const s = await createSession(db, "u-priya", {}, new Date());
    const learner = await studioHandlers.list(new Request("http://x/api/studio/courses", { headers: { cookie: `sc_session=${s.token}` } }));
    expect(learner.status).toBe(403);
    const mine = await createSession(db, "u-ananya", {}, new Date());
    const ok = await studioHandlers.list(new Request("http://x/api/studio/courses", { headers: { cookie: `sc_session=${mine.token}` } }));
    expect(ok.status).toBe(200);
    const noCsrf = await studioHandlers.create(new Request("http://x/api/studio/courses", { method: "POST", headers: { cookie: `sc_session=${mine.token}`, "content-type": "application/json" }, body: JSON.stringify({ title: "Over HTTP Course" }) }));
    expect(noCsrf.status).toBe(403);
    const made = await studioHandlers.create(new Request("http://x/api/studio/courses", { method: "POST", headers: { cookie: `sc_session=${mine.token}`, "content-type": "application/json", "x-csrf-token": mine.csrfToken }, body: JSON.stringify({ title: "Over HTTP Course" }) }));
    expect(made.status).toBe(200);
    expect((await made.json()).id).toMatch(/^c-/);
  });
});
