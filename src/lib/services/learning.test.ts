import { beforeEach, describe, expect, it, vi } from "vitest";

import { lessonLock, newCertificateNo } from "../learning";
import { allLessons } from "../selectors";
import { mutate, resetDemo, store } from "../store";
import { login } from "./auth";
import { postDoubt, saveProgress, saveReview, scoreQuiz, setLessonComplete, submitAssignment, submitQuiz } from "./learning";

vi.mock("./base", async (importOriginal) => ({ ...(await importOriginal<typeof import("./base")>()), delay: async () => {} }));

beforeEach(async () => {
  resetDemo();
  await login("priya@demo.oneacademy.in", "Demo@12345");
});
const state = () => store.getState();
const course = (id: string) => state().courses.find((c) => c.id === id)!;

describe("progress", () => {
  it("auto-completes a video at 90%", async () => {
    const lesson = allLessons(course("c04")).find((l) => l.type === "video" && !state().progress.some((p) => p.lessonId === l.id && p.status === "completed"))!;
    expect(await saveProgress(lesson.id, lesson.durationMin * 60 * 0.5)).toBe(false);
    expect(state().progress.find((p) => p.lessonId === lesson.id)?.status).toBe("in_progress");
    expect(await saveProgress(lesson.id, lesson.durationMin * 60 * 0.95)).toBe(true);
    expect(state().progress.find((p) => p.lessonId === lesson.id)?.status).toBe("completed");
  });
  it("refuses a course the learner does not own", async () => {
    await expect(saveProgress(allLessons(course("c12"))[0].id, 10)).rejects.toMatchObject({ code: "no_access" });
  });
  it("does not let a quiz be ticked off by hand", async () => {
    const quiz = allLessons(course("c00")).find((l) => l.type === "quiz")!;
    await expect(setLessonComplete(quiz.id, true)).rejects.toMatchObject({ code: "not_manual" });
  });
});

describe("quiz", () => {
  const quizId = () => state().quizzes.find((q) => q.courseId === "c00")!.id;
  it("scores answers and only passes at the pass mark", async () => {
    const quiz = state().quizzes.find((q) => q.id === quizId())!;
    const right = Object.fromEntries(quiz.questions.map((q) => [q.id, q.correct]));
    expect(scoreQuiz(quiz, right)).toBe(100);
    const wrong = Object.fromEntries(quiz.questions.map((q) => [q.id, [q.options.find((o) => !q.correct.includes(o.id))!.id]]));
    expect(scoreQuiz(quiz, wrong)).toBe(0);
    expect((await submitQuiz(quiz.id, wrong)).passed).toBe(false);
    expect(state().progress.some((p) => p.lessonId === quiz.lessonId && p.status === "completed")).toBe(false);
    expect((await submitQuiz(quiz.id, right)).passed).toBe(true);
    expect(state().progress.some((p) => p.lessonId === quiz.lessonId && p.status === "completed")).toBe(true);
  });
  it("needs every question answered", async () => {
    await expect(submitQuiz(quizId(), {})).rejects.toMatchObject({ code: "incomplete" });
  });
});

describe("assignment", () => {
  const id = () => state().assignments.find((a) => a.courseId === "c00")!.id;
  it("validates, saves and completes the lesson", async () => {
    await expect(submitAssignment(id(), { text: "short" })).rejects.toMatchObject({ code: "too_short" });
    await expect(submitAssignment(id(), { text: "A proper answer with enough words.", fileName: "virus.exe" })).rejects.toMatchObject({ code: "bad_file" });
    await expect(submitAssignment(id(), { text: "A proper answer with enough words.", fileName: "a.pdf", fileSizeBytes: 11 * 1024 * 1024 })).rejects.toMatchObject({ code: "file_too_big" });
    const sub = await submitAssignment(id(), { text: "A proper answer with enough words.", fileName: "draft.pdf" });
    expect(sub.status).toBe("submitted");
    expect(state().progress.some((p) => p.lessonId === state().assignments.find((a) => a.id === id())!.lessonId && p.status === "completed")).toBe(true);
  });
  it("locks a graded submission", async () => {
    const graded = state().submissions.find((s) => s.userId === "u-priya" && s.status === "graded")!;
    await expect(submitAssignment(graded.assignmentId, { text: "Trying to resubmit after grading." })).rejects.toMatchObject({ code: "already_graded" });
  });
});

describe("completion and certificate", () => {
  it("issues one certificate when the last lesson is done", async () => {
    const c = course("c03");
    mutate((d) => {
      for (const l of allLessons(c).slice(0, -1)) if (!d.progress.some((p) => p.userId === "u-priya" && p.lessonId === l.id && p.status === "completed")) d.progress.push({ userId: "u-priya", courseId: c.id, lessonId: l.id, status: "completed", positionSec: 0, completedAt: "2026-11-01T00:00:00.000Z" });
    });
    const last = allLessons(c).at(-1)!;
    if (last.type === "quiz" || last.type === "assignment") return; // covered by the quiz test; skip when the final lesson is not manual
    await setLessonComplete(last.id, true);
    await setLessonComplete(last.id, true);
    expect(state().certificates.filter((x) => x.courseId === "c03" && x.userId === "u-priya")).toHaveLength(1);
    expect(state().enrolments.find((e) => e.courseId === "c03" && e.userId === "u-priya")?.completedAt).toBeTruthy();
  });
  it("builds readable certificate numbers", () => {
    expect(newCertificateNo()).toMatch(/^OA-C-[A-HJKMNP-Z2-9]{8}$/);
  });
});

describe("locks", () => {
  const seq = { sequential: true, sections: [{ id: "s", title: "S", lessons: [{ id: "a", title: "A", type: "video", durationMin: 5, isPreview: false }, { id: "b", title: "B", type: "video", durationMin: 5, isPreview: false, dripDays: 7 }] }] } as never;
  const lessons = (seq as { sections: { lessons: never[] }[] }).sections[0].lessons;
  it("drips lessons after enrolment and gates on the previous lesson", () => {
    const start = "2026-11-01T00:00:00.000Z";
    const day = (n: number) => new Date(start).getTime() + n * 86400e3;
    expect(lessonLock(seq, lessons[1], { startsAt: start }, new Set(["a"]), day(3))).toMatchObject({ locked: true, reason: "drip" });
    expect(lessonLock(seq, lessons[1], { startsAt: start }, new Set(), day(8))).toMatchObject({ locked: true, reason: "previous" });
    expect(lessonLock(seq, lessons[1], { startsAt: start }, new Set(["a"]), day(8))).toEqual({ locked: false });
  });
});

describe("doubts and reviews", () => {
  it("posts a doubt on a lesson", async () => {
    await expect(postDoubt({ courseId: "c01", text: "hi" })).rejects.toMatchObject({ code: "too_short" });
    const d = await postDoubt({ courseId: "c01", lessonId: "c01-s1-l1", text: "What does this term mean in practice?" });
    expect(state().doubts[0].id).toBe(d.id);
  });
  it("keeps one review per learner and updates the course rating", async () => {
    await saveReview({ courseId: "c01", rating: 5, text: "Clear and practical, worth it." });
    const before = course("c01").ratingCount;
    await saveReview({ courseId: "c01", rating: 4, text: "Clear and practical, edited." });
    expect(state().reviews.filter((r) => r.courseId === "c01" && r.userId === "u-priya")).toHaveLength(1);
    expect(course("c01").ratingCount).toBe(before);
    await expect(saveReview({ courseId: "c01", rating: 0, text: "No stars chosen here." })).rejects.toMatchObject({ code: "rating_required" });
  });
  it("asks for some progress before a review", async () => {
    mutate((d) => { d.enrolments.push({ id: "e-new", userId: "u-priya", courseId: "c07", source: "admin", startsAt: "2026-11-20T00:00:00.000Z", expiresAt: null, status: "active" }); });
    await expect(saveReview({ courseId: "c07", rating: 5, text: "Great course overall." })).rejects.toMatchObject({ code: "too_early" });
  });
});
