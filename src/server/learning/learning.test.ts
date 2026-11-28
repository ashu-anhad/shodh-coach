import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createSeedState } from "~/data/seed";
import { ROLE_PERMISSIONS } from "~/data/roles";
import { createSession } from "../auth/sessions";
import { buildPublicSnapshot } from "../catalogue/snapshot";
import { type Db, setDatabase } from "../db/client";
import * as t from "../db/schema";
import { createTestDb } from "../db/testing";
import { seedDatabase } from "../seed";
import { gradeSubmission, gradingData, postAnnouncement } from "../studio/grading";
import { learningHandlers } from "./handlers";
import * as learning from "./service";

let db: Db;
let close: () => Promise<void>;
const state = createSeedState();
const actor = (id: string) => ({ id, permissions: new Set(state.users.find((u) => u.id === id)!.roles.flatMap((r) => ROLE_PERMISSIONS[r])) });
const c00 = state.courses.find((c) => c.id === "c00")!;
const lessons = c00.sections.flatMap((s) => s.lessons);
const byType = (type: string) => lessons.find((l) => l.type === type)!;
const quiz = state.quizzes.find((q) => q.id === byType("quiz").quizId)!;
const rightAnswers = Object.fromEntries(quiz.questions.map((q) => [q.id, q.correct]));
const assignmentId = byType("assignment").assignmentId!;
const ARJUN = "u-arjun"; // a learner with no enrolments

beforeAll(async () => {
  ({ db, close } = await createTestDb());
  await seedDatabase(db, state);
  setDatabase(db);
}, 120000);
afterAll(async () => { setDatabase(undefined); await close(); });

describe("enrolment-gated access", () => {
  it("refuses every kind of lesson change before enrolment", async () => {
    await expect(learning.saveProgress(db, ARJUN, byType("video").id, 30)).rejects.toMatchObject({ code: "no_access" });
    await expect(learning.setLessonComplete(db, ARJUN, byType("text").id, true)).rejects.toMatchObject({ code: "no_access" });
    await expect(learning.submitQuiz(db, ARJUN, quiz.id, rightAnswers)).rejects.toMatchObject({ code: "no_access" });
    await expect(learning.submitAssignment(db, ARJUN, assignmentId, { text: "A long enough answer for the assignment." })).rejects.toMatchObject({ code: "no_access" });
    await expect(learning.saveReview(db, ARJUN, { courseId: c00.id, rating: 5, text: "Great course overall." })).rejects.toMatchObject({ code: "no_access" });
  });
  it("enrols in a free course once, and refuses a paid one", async () => {
    await learning.enrolFree(db, ARJUN, c00.id);
    await learning.enrolFree(db, ARJUN, c00.id);
    expect(await db.select().from(t.enrolments).where(and(eq(t.enrolments.userId, ARJUN), eq(t.enrolments.courseId, c00.id)))).toHaveLength(1);
    const paid = state.courses.find((c) => c.pricePaise > 0 && c.status === "published")!;
    await expect(learning.enrolFree(db, ARJUN, paid.id)).rejects.toMatchObject({ code: "not_free" });
  });
  it("treats an expired enrolment as no access", async () => {
    const paid = state.courses.find((c) => c.pricePaise > 0 && c.status === "published" && !state.enrolments.some((e) => e.userId === ARJUN && e.courseId === c.id))!;
    await db.insert(t.enrolments).values({ userId: ARJUN, courseId: paid.id, source: "purchase", startsAt: new Date("2025-01-01"), expiresAt: new Date("2025-06-01"), status: "active" });
    const first = paid.sections[0].lessons[0];
    await expect(learning.saveProgress(db, ARJUN, first.id, 10)).rejects.toMatchObject({ code: "no_access" });
  });
  it("checks drip and sequential locks on the server", async () => {
    const drip = state.courses.find((c) => c.sections.some((s) => s.lessons.some((l) => l.dripDays)))!;
    const locked = drip.sections.flatMap((s) => s.lessons).find((l) => l.dripDays)!;
    await db.insert(t.enrolments).values({ userId: ARJUN, courseId: drip.id, source: "admin", startsAt: new Date(), status: "active" });
    await expect(learning.setLessonComplete(db, ARJUN, locked.id, true)).rejects.toMatchObject({ code: "locked" });
    const seq = state.courses.find((c) => c.sequential && !c.sections.some((s) => s.lessons.some((l) => l.dripDays)))!;
    await db.insert(t.enrolments).values({ userId: ARJUN, courseId: seq.id, source: "admin", startsAt: new Date(), status: "active" });
    const second = seq.sections.flatMap((s) => s.lessons)[1];
    await expect(learning.saveProgress(db, ARJUN, second.id, 5)).rejects.toMatchObject({ code: "locked" });
  });
  it("hides lesson text and links from the public catalogue except on preview lessons, and gives them to learners", async () => {
    const snap = await buildPublicSnapshot(db);
    const textLesson = snap.courses.find((c) => c.id === c00.id)!.sections.flatMap((s) => s.lessons).find((l) => l.type === "text")!;
    expect(textLesson.isPreview || textLesson.body === undefined).toBe(true);
    const mine = await learning.myLearning(db, ARJUN);
    expect(mine.lessonContent[byType("text").id]?.body).toBe(byType("text").body);
  });
});

describe("a learner finishes a course", () => {
  it("saves the video position and completes the lesson at 90%", async () => {
    const v = byType("video");
    expect(await learning.saveProgress(db, ARJUN, v.id, 60)).toBe(false);
    expect((await learning.myLearning(db, ARJUN)).progress.find((p) => p.lessonId === v.id)).toMatchObject({ status: "in_progress", positionSec: 60 });
    expect(await learning.saveProgress(db, ARJUN, v.id, v.durationMin * 60)).toBe(true);
    expect(await learning.saveProgress(db, ARJUN, v.id, v.durationMin * 60)).toBe(false); // only once
  });
  it("lets reading lessons be marked complete by hand, but not quizzes", async () => {
    await learning.setLessonComplete(db, ARJUN, byType("text").id, true);
    await expect(learning.setLessonComplete(db, ARJUN, byType("quiz").id, true)).rejects.toMatchObject({ code: "not_manual" });
  });
  it("hides quiz answers until a submission, marks on the server and completes on a pass", async () => {
    const mine = await learning.myLearning(db, ARJUN);
    expect(mine.quizzes.find((q) => q.id === quiz.id)!.questions.every((q) => q.correct.length === 0 && q.explanation === "")).toBe(true);
    await expect(learning.submitQuiz(db, ARJUN, quiz.id, {})).rejects.toMatchObject({ code: "incomplete" });
    const wrong = Object.fromEntries(quiz.questions.map((q) => [q.id, [q.options.find((o) => !q.correct.includes(o.id))!.id]]));
    const failed = await learning.submitQuiz(db, ARJUN, quiz.id, wrong);
    expect(failed.attempt).toMatchObject({ scorePct: 0, passed: false });
    expect(failed.quiz.questions[0].correct.length).toBeGreaterThan(0);
    const passed = await learning.submitQuiz(db, ARJUN, quiz.id, rightAnswers);
    expect(passed.attempt).toMatchObject({ scorePct: 100, passed: true });
  });
  it("checks an assignment's text and file, keeps the file in the database, and allows a resubmit", async () => {
    await expect(learning.submitAssignment(db, ARJUN, assignmentId, { text: "short" })).rejects.toMatchObject({ code: "too_short" });
    await expect(learning.submitAssignment(db, ARJUN, assignmentId, { text: "A long enough answer for the assignment.", file: { name: "virus.exe", mime: "application/x-msdownload", data: Buffer.from("x") } })).rejects.toMatchObject({ code: "bad_file" });
    const s = await learning.submitAssignment(db, ARJUN, assignmentId, { text: "A long enough answer for the assignment.", file: { name: "draft.pdf", mime: "application/pdf", data: Buffer.from("%PDF-1.4 test") } });
    expect(s).toMatchObject({ status: "submitted", fileName: "draft.pdf" });
    const again = await learning.submitAssignment(db, ARJUN, assignmentId, { text: "A revised answer that is long enough." });
    expect(again).toMatchObject({ id: s.id, fileName: "draft.pdf" }); // the earlier file is kept
    expect((await learning.submissionFile(db, actor(ARJUN), s.id)).data.toString()).toBe("%PDF-1.4 test");
    await expect(learning.submissionFile(db, actor("u-priya"), s.id)).rejects.toMatchObject({ code: "not_found" });
    await expect(learning.submissionFile(db, actor("u-vikram"), s.id)).rejects.toMatchObject({ code: "not_found" }); // teaches other courses
    expect((await learning.submissionFile(db, actor("u-ananya"), s.id)).filename).toBe("draft.pdf");
  });
  it("issues one certificate when the last lesson is done, with a notification and an email", async () => {
    expect((await learning.myLearning(db, ARJUN)).certificates.filter((c) => c.courseId === c00.id)).toHaveLength(0);
    for (const l of lessons.filter((x) => x.type !== "quiz" && x.type !== "assignment")) {
      if (l.type === "video") await learning.saveProgress(db, ARJUN, l.id, l.durationMin * 60);
      else await learning.setLessonComplete(db, ARJUN, l.id, true);
    }
    const mine = await learning.myLearning(db, ARJUN);
    const certs = mine.certificates.filter((c) => c.courseId === c00.id);
    expect(certs).toHaveLength(1);
    expect(certs[0]).toMatchObject({ status: "valid", type: "completion", title: c00.title });
    expect(mine.enrolments.find((e) => e.courseId === c00.id)?.completedAt).toBeTruthy();
    expect(mine.notifications.some((n) => n.title === "Certificate issued")).toBe(true);
    expect(await db.select().from(t.jobs).where(eq(t.jobs.kind, "email.send"))).not.toHaveLength(0);
    // undo and redo a lesson: still one certificate
    await learning.setLessonComplete(db, ARJUN, byType("text").id, false);
    await learning.setLessonComplete(db, ARJUN, byType("text").id, true);
    expect((await learning.myLearning(db, ARJUN)).certificates.filter((c) => c.courseId === c00.id)).toHaveLength(1);
  });
  it("verifies a certificate in public with only what is printed on it", async () => {
    const cert = (await learning.myLearning(db, ARJUN)).certificates.find((c) => c.courseId === c00.id)!;
    const shown = await learning.verifyCertificate(db, cert.certificateNo.toLowerCase());
    expect(shown).toMatchObject({ certificateNo: cert.certificateNo, status: "valid", recipientName: cert.recipientName });
    expect(shown).not.toHaveProperty("userId");
    await expect(learning.verifyCertificate(db, "SC-C-NOPE")).rejects.toMatchObject({ code: "not_found" });
  });
  it("allows one name correction across all certificates", async () => {
    const cert = (await learning.myLearning(db, ARJUN)).certificates.find((c) => c.courseId === c00.id)!;
    await expect(learning.requestNameCorrection(db, "u-priya", cert.id, "Someone Else")).rejects.toMatchObject({ code: "not_found" });
    expect((await learning.requestNameCorrection(db, ARJUN, cert.id, "Arjun K. Mehta")).nameCorrection).toMatchObject({ status: "pending" });
    await expect(learning.requestNameCorrection(db, ARJUN, cert.id, "Arjun Mehta")).rejects.toMatchObject({ code: "already_used" });
  });
});

describe("reviews", () => {
  it("needs 25% progress, keeps one review per learner and recomputes the rating", async () => {
    const fresh = "u-blocked";
    await learning.enrolFree(db, fresh, c00.id);
    await expect(learning.saveReview(db, fresh, { courseId: c00.id, rating: 4, text: "Too early to say." })).rejects.toMatchObject({ code: "too_early" });
    await learning.saveReview(db, ARJUN, { courseId: c00.id, rating: 5, text: "Clear and practical." });
    const r = await learning.saveReview(db, ARJUN, { courseId: c00.id, rating: 3, text: "Changed my mind a little." });
    expect(r.rating).toBe(3);
    const rows = await db.select().from(t.reviews).where(and(eq(t.reviews.courseId, c00.id), eq(t.reviews.userId, ARJUN)));
    expect(rows).toHaveLength(1);
    const visible = await db.select().from(t.reviews).where(and(eq(t.reviews.courseId, c00.id), eq(t.reviews.status, "visible")));
    const [course] = await db.select().from(t.courses).where(eq(t.courses.id, c00.id));
    expect(course.ratingCount).toBe(visible.length);
    expect(Number(course.rating)).toBeCloseTo(Math.round((visible.reduce((s, x) => s + x.rating, 0) / visible.length) * 10) / 10, 2);
  });
});

describe("studio grading and announcements", () => {
  it("shows the queue only for gradable courses, grades with the rubric and notifies the learner", async () => {
    const sub = (await learning.myLearning(db, ARJUN)).submissions.find((s) => s.assignmentId === assignmentId)!;
    expect((await gradingData(db, actor("u-ananya"))).submissions.some((s) => s.id === sub.id)).toBe(true);
    expect((await gradingData(db, actor("u-vikram"))).submissions.some((s) => s.id === sub.id)).toBe(false);
    expect((await gradingData(db, actor("u-ta"))).users.find((u) => u.id === ARJUN)?.email).toBe("");
    await expect(gradingData(db, actor("u-priya"))).rejects.toMatchObject({ code: "forbidden" });
    const rubric = state.assignments.find((a) => a.id === assignmentId)!.rubric;
    await expect(gradeSubmission(db, actor("u-vikram"), sub.id, { scores: rubric.map(() => 5), feedback: "Well argued throughout.", outcome: "graded" })).rejects.toMatchObject({ code: "forbidden" });
    await expect(gradeSubmission(db, actor("u-ananya"), sub.id, { scores: [9], feedback: "Well argued throughout.", outcome: "graded" })).rejects.toMatchObject({ code: "scores" });
    await gradeSubmission(db, actor("u-ananya"), sub.id, { scores: rubric.map(() => 4), feedback: "Well argued throughout.", outcome: "graded" });
    const mine = await learning.myLearning(db, ARJUN);
    expect(mine.submissions.find((s) => s.id === sub.id)).toMatchObject({ status: "graded", grade: 80 });
    expect(mine.notifications.some((n) => n.title === "Your assignment was graded")).toBe(true);
    await expect(learning.submitAssignment(db, ARJUN, assignmentId, { text: "Trying again after the grade." })).rejects.toMatchObject({ code: "already_graded" });
  });
  it("posts an announcement for the course team only, to enrolled learners", async () => {
    await expect(postAnnouncement(db, actor("u-vikram"), { courseId: c00.id, title: "Hello", body: "Not my course at all." })).rejects.toMatchObject({ code: "forbidden" });
    await postAnnouncement(db, actor("u-ananya"), { courseId: c00.id, title: "New reading list", body: "Check the resources tab this week." });
    const mine = await learning.myLearning(db, ARJUN);
    expect(mine.announcements.some((a) => a.title === "New reading list")).toBe(true);
    expect(mine.notifications.some((n) => n.title.endsWith("New reading list"))).toBe(true);
  });
});

describe("over HTTP", () => {
  const cookieFor = async (userId: string) => {
    const s = await createSession(db, userId, {}, new Date());
    return { cookie: `sc_session=${s.token}`, csrf: s.csrfToken };
  };
  it("needs a login for my data and returns only mine", async () => {
    expect((await learningHandlers.mine(new Request("http://x/api/me/learning"))).status).toBe(401);
    const { cookie } = await cookieFor("u-priya");
    const res = await learningHandlers.mine(new Request("http://x/api/me/learning", { headers: { cookie } }));
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.enrolments.every((e: { userId: string }) => e.userId === "u-priya")).toBe(true);
    expect(body.certificates.every((c: { userId: string }) => c.userId === "u-priya")).toBe(true);
  });
  it("takes an assignment file as a multipart form, with the CSRF token", async () => {
    const { cookie, csrf } = await cookieFor("u-priya");
    const form = new FormData();
    form.set("text", "My answer to the assignment, long enough.");
    form.set("file", new File(["hello"], "notes.txt", { type: "text/plain" }));
    const send = (headers: Record<string, string>) => learningHandlers.assignment(new Request("http://x/api/learn/assignments/a/submission", { method: "POST", headers: { cookie, ...headers }, body: form }), { params: { id: state.assignments.find((a) => ["c01", "c03", "c04"].includes(a.courseId) && !state.submissions.some((x) => x.assignmentId === a.id && x.userId === "u-priya"))!.id } });
    expect((await send({})).status).toBe(403); // no CSRF token
    const res = await send({ "x-csrf-token": csrf });
    expect(res.status).toBe(200);
    expect((await res.json()).submission.fileName).toBe("notes.txt");
  });
  it("verifies a certificate without a login", async () => {
    const no = state.certificates[0].certificateNo;
    const res = await learningHandlers.verify(new Request(`http://x/api/certificates/${no}`), { params: { no } });
    expect((await res.json()).certificate.certificateNo).toBe(no);
  });
});
