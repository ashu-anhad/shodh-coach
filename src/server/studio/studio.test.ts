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
import { createCourse, listStudioCourses, saveAssignment, saveCurriculum, saveQuiz, setCourseStatus, updateCourse, type Actor } from "./courses";
import { studioHandlers } from "./handlers";

let db: Db;
let close: () => Promise<void>;
const state = createSeedState();
const actor = (id: string): Actor => ({ id, permissions: new Set(state.users.find((u) => u.id === id)!.roles.flatMap((r) => ROLE_PERMISSIONS[r])) });
const ananya = () => actor("u-ananya");
const vikram = () => actor("u-vikram");
const content = () => actor("u-content");
const lesson = (id: string, extra: Record<string, unknown> = {}) => ({ id, title: `Lesson ${id}`, type: "video" as const, durationMin: 8, isPreview: false, videoName: `${id}.mp4`, ...extra });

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
    await saveCurriculum(db, ananya(), id, [{ id: `sec-${id}`, title: "Start", lessons: [lesson(`q-${id}`, { type: "quiz", videoName: undefined }), lesson(`a-${id}`, { type: "assignment", videoName: undefined })] }]);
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
    await expect(saveCurriculum(db, ananya(), id, [{ id: `sec-${id}`, title: "Start", lessons: [lesson(`q-${id}`, { type: "quiz", videoName: undefined, quizId: otherQuiz.id })] }])).rejects.toMatchObject({ code: "id_taken" });
    await expect(saveCurriculum(db, ananya(), id, [{ id: `sec-${id}`, title: "Start", lessons: [lesson(`a-${id}`, { type: "assignment", videoName: undefined, assignmentId: otherAssignment.id })] }])).rejects.toMatchObject({ code: "id_taken" });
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
