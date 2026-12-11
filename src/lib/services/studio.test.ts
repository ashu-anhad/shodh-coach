import { beforeEach, describe, expect, it, vi } from "vitest";

import { allLessons } from "../selectors";
import { mutate, resetDemo, store } from "../store";
import { login } from "./auth";
import { markAttendance } from "./studio";
import { cancelSession, createCourse, endSession, gradeSubmission, newLesson, postAnnouncement, saveAssignment, saveAvailability, saveCurriculum, saveQuiz, saveSession, setCourseStatus, updateCourse } from "./studio";

vi.mock("./base", async (importOriginal) => ({ ...(await importOriginal<typeof import("./base")>()), delay: async () => {} }));

const state = () => store.getState();
const as = (name: string) => login(`${name === "ta" ? "rahul.ta" : name}@demo.shodhcoach.in`, "Demo@12345");
beforeEach(() => resetDemo());

describe("permissions", () => {
  it("keeps learners out and instructors to their own courses", async () => {
    await as("priya");
    await expect(createCourse({ title: "My own course here" })).rejects.toMatchObject({ code: "forbidden" });
    await as("vikram");
    await expect(updateCourse("c01", { subtitle: "x" })).rejects.toMatchObject({ code: "forbidden" }); // Ananya's course
    await updateCourse("c12", { subtitle: "Updated subtitle" });
    expect(state().courses.find((c) => c.id === "c12")?.subtitle).toBe("Updated subtitle");
  });
});

describe("course authoring", () => {
  it("creates a draft, edits pricing and checks the rules", async () => {
    await as("ananya");
    const c = await createCourse({ title: "Mixed Methods in Practice" });
    expect(c).toMatchObject({ status: "draft", instructorIds: ["u-ananya"], slug: "mixed-methods-in-practice" });
    await expect(updateCourse(c.id, { pricePaise: -5 })).rejects.toMatchObject({ code: "bad_price" });
    await expect(updateCourse(c.id, { pricePaise: 100000, compareAtPaise: 90000 })).rejects.toMatchObject({ code: "bad_compare" });
    await expect(updateCourse(c.id, { slug: "Bad Slug" })).rejects.toMatchObject({ code: "bad_slug" });
    await expect(updateCourse(c.id, { slug: "finding-a-researchable-topic" })).rejects.toMatchObject({ code: "slug_taken" });
    await updateCourse(c.id, { pricePaise: 100000, compareAtPaise: 150000, seoTitle: "Mixed methods" });
    expect(state().courses.find((x) => x.id === c.id)?.compareAtPaise).toBe(150000);
  });

  it("saves the curriculum and creates content records for quiz and assignment lessons", async () => {
    await as("ananya");
    const c = await createCourse({ title: "Mixed Methods in Practice" });
    const quiz = { ...newLesson("quiz"), title: "Check yourself" };
    const asg = { ...newLesson("assignment"), title: "Design your study" };
    await saveCurriculum(c.id, [{ id: "s1", title: "Start", lessons: [newLesson("video"), quiz, asg] }]);
    expect(state().quizzes.some((q) => q.lessonId === quiz.id)).toBe(true);
    expect(state().assignments.some((a) => a.lessonId === asg.id)).toBe(true);
    await expect(saveCurriculum(c.id, [])).rejects.toMatchObject({ code: "no_sections" });
    await expect(saveCurriculum(c.id, [{ id: "s1", title: "Start", lessons: [{ ...newLesson(), durationMin: 9999 }] }])).rejects.toMatchObject({ code: "duration" });
    await saveCurriculum(c.id, [{ id: "s1", title: "Start", lessons: [newLesson("video")] }]); // drops both lessons
    expect(state().quizzes.some((q) => q.courseId === c.id)).toBe(false);
  });

  it("walks a course through review and publishing", async () => {
    await as("ananya");
    const c = await createCourse({ title: "Mixed Methods in Practice" });
    await expect(setCourseStatus(c.id, "submit")).rejects.toMatchObject({ code: "not_ready" });
    const lessons = [1, 2, 3].map((n) => ({ ...newLesson("video"), title: `Lesson ${n}`, youtubeId: "aBc_123-xYz", isPreview: n === 1 }));
    await saveCurriculum(c.id, [{ id: "s1", title: "Start", lessons }]);
    await updateCourse(c.id, { description: "A practical course on combining survey and interview data in one doctoral study.", outcomes: ["Design a mixed methods study"] });
    await setCourseStatus(c.id, "submit");
    expect(state().courses.find((x) => x.id === c.id)?.status).toBe("in_review");
    await expect(setCourseStatus(c.id, "approve")).rejects.toMatchObject({ code: "forbidden" });
    await as("content");
    await expect(setCourseStatus(c.id, "reject", "no")).rejects.toMatchObject({ code: "note_required" });
    await setCourseStatus(c.id, "reject", "Add a free preview video and more detail.");
    expect(state().courses.find((x) => x.id === c.id)).toMatchObject({ status: "draft", reviewNote: "Add a free preview video and more detail." });
    await as("ananya");
    await setCourseStatus(c.id, "submit");
    await as("content");
    await setCourseStatus(c.id, "approve");
    expect(state().courses.find((x) => x.id === c.id)?.status).toBe("published");
    expect(state().notifications.some((n) => n.userId === "u-ananya" && n.title === "Your course was published")).toBe(true);
  });
});

describe("quizzes and assignments", () => {
  it("validates before saving", async () => {
    await as("ananya");
    const quiz = structuredClone(state().quizzes.find((q) => q.courseId === "c01")!);
    await saveQuiz({ ...quiz, passPct: 70 });
    expect(state().quizzes.find((q) => q.id === quiz.id)?.passPct).toBe(70);
    await expect(saveQuiz({ ...quiz, passPct: 0 })).rejects.toMatchObject({ code: "pass_mark" });
    await expect(saveQuiz({ ...quiz, questions: [{ ...quiz.questions[0], correct: [] }] })).rejects.toMatchObject({ code: "correct" });
    const a = structuredClone(state().assignments.find((x) => x.courseId === "c01")!);
    await expect(saveAssignment({ ...a, brief: "short" })).rejects.toMatchObject({ code: "brief" });
    await saveAssignment({ ...a, rubric: ["Clear", " ", "Reasoned"] });
    expect(state().assignments.find((x) => x.id === a.id)?.rubric).toEqual(["Clear", "Reasoned"]);
  });
});

describe("sessions", () => {
  const future = () => new Date(Date.now() + 5 * 86400e3).toISOString();
  it("creates, edits and cancels with notices and refunds", async () => {
    await as("ananya");
    const id = await saveSession({ title: "Writing sprint evening", description: "Write together.", type: "writing", startsAt: future(), durationMin: 90, capacity: 10, access: "paid", pricePaise: 20000 });
    await expect(saveSession({ title: "Hi", description: "", type: "webinar", startsAt: future(), durationMin: 60, access: "public" })).rejects.toMatchObject({ code: "title_required" });
    await expect(saveSession({ title: "Paid but free", description: "", type: "webinar", startsAt: future(), durationMin: 60, access: "paid" })).rejects.toMatchObject({ code: "price_required" });
    mutate((d) => {
      d.registrations.push({ id: "rg-x", sessionId: id, userId: "u-priya", name: "Priya Menon", email: "priya@demo.shodhcoach.in", status: "registered", createdAt: new Date().toISOString() });
      d.sessions.find((s) => s.id === id)!.registered = 1;
      d.orders.push({ id: "o-x", orderNo: "SC-26-999999", userId: "u-priya", status: "paid", subtotalPaise: 20000, discountPaise: 0, totalPaise: 20000, createdAt: new Date().toISOString(), paidAt: new Date().toISOString(), method: "upi", billing: { name: "P", email: "p@x.in", stateCode: "27", address: "Pune" }, items: [{ type: "session", id, title: "Writing sprint", unitPaise: 20000, discountPaise: 0, totalPaise: 20000 }], invoiceNo: "SC/2026-27/000999" });
    });
    await expect(saveSession({ id, title: "Writing sprint evening", description: "", type: "writing", startsAt: future(), durationMin: 90, capacity: 0, access: "paid", pricePaise: 20000 })).rejects.toMatchObject({ code: "capacity" });
    await cancelSession(id);
    expect(state().sessions.find((s) => s.id === id)?.status).toBe("cancelled");
    expect(state().orders.find((o) => o.id === "o-x")?.status).toBe("refunded");
    expect(state().notifications.some((n) => n.userId === "u-priya" && n.title === "Session cancelled")).toBe(true);
    await expect(cancelSession(id)).rejects.toMatchObject({ code: "bad_state" });
  });
  it("marks attendance and ends a session with a recording", async () => {
    await as("ananya");
    await markAttendance("rg1", "attended");
    expect(state().registrations.find((r) => r.id === "rg1")?.status).toBe("attended");
    await endSession("s01", true);
    expect(state().sessions.find((s) => s.id === "s01")).toMatchObject({ status: "ended", recordingAvailable: true });
  });
});

describe("grading, announcements, mentoring", () => {
  it("grades with the rubric and asks for a revision", async () => {
    await as("priya");
    const { submitAssignment } = await import("./learning");
    const asg = state().assignments.find((a) => a.courseId === "c00")!;
    const sub = await submitAssignment(asg.id, { text: "My plan is to follow the roadmap stage by stage." });
    await as("ta");
    await expect(gradeSubmission(sub.id, { scores: [5], feedback: "Good work overall.", outcome: "graded" })).rejects.toMatchObject({ code: "scores" });
    await gradeSubmission(sub.id, { scores: asg.rubric.map(() => 4), feedback: "Clear plan, add examples.", outcome: "graded" });
    expect(state().submissions.find((s) => s.id === sub.id)).toMatchObject({ status: "graded", grade: 80 });
    expect(state().notifications.some((n) => n.userId === "u-priya" && n.title === "Your assignment was graded")).toBe(true);
    await as("priya");
    await expect(submitAssignment(asg.id, { text: "Trying again after the grade." })).rejects.toMatchObject({ code: "already_graded" });
  });
  it("lets a learner resubmit after a revision request", async () => {
    await as("priya");
    const { submitAssignment } = await import("./learning");
    const asg = state().assignments.find((a) => a.courseId === "c00")!;
    const sub = await submitAssignment(asg.id, { text: "First attempt with a short plan only." });
    await as("ta");
    await gradeSubmission(sub.id, { scores: asg.rubric.map(() => 2), feedback: "Please add reasons for each step.", outcome: "revision" });
    await as("priya");
    await submitAssignment(asg.id, { text: "Second attempt with reasons for every step." });
    expect(state().submissions.find((s) => s.id === sub.id)?.status).toBe("submitted");
  });
  it("announces to the learners of a course", async () => {
    await as("ananya");
    await postAnnouncement({ courseId: "c01", title: "Bring your timeline", body: "Please bring your draft timeline to the next live session." });
    expect(state().announcements[0].title).toBe("Bring your timeline");
    expect(state().notifications.some((n) => n.userId === "u-priya" && n.title.includes("Bring your timeline"))).toBe(true);
  });
  it("checks availability windows", async () => {
    await as("ananya");
    await expect(saveAvailability({ weekly: [{ weekday: 1, start: "20:00", end: "18:00" }], bufferMin: 10, maxPerDay: 3, price30Paise: 1, price60Paise: 2 })).rejects.toMatchObject({ code: "hours" });
    await expect(saveAvailability({ weekly: [{ weekday: 1, start: "10:00", end: "12:00" }, { weekday: 1, start: "11:00", end: "13:00" }], bufferMin: 10, maxPerDay: 3, price30Paise: 1, price60Paise: 2 })).rejects.toMatchObject({ code: "overlap" });
    await saveAvailability({ weekly: [{ weekday: 3, start: "09:00", end: "11:00" }], bufferMin: 10, maxPerDay: 2, price30Paise: 50000, price60Paise: 90000 });
    expect(state().mentors.find((m) => m.userId === "u-ananya")).toMatchObject({ maxPerDay: 2, price30Paise: 50000 });
    await as("content");
    await expect(saveAvailability({ weekly: [], bufferMin: 0, maxPerDay: 1, price30Paise: 0, price60Paise: 0 })).rejects.toMatchObject({ code: "forbidden" });
  });
});

void allLessons;
