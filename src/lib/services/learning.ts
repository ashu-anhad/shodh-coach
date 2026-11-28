import { api, apiForm, loadMine, loadPublic } from "../api/client";
import { API_MODE } from "../api/mode";
import { newCertificateNo, VIDEO_COMPLETE_AT } from "../learning";
import { mutate, store } from "../store";
import { allLessons, courseMinutes, isEnrolmentLive } from "../selectors";
import type { AppState, Course, Lesson, Quiz, QuizAttempt, Review, Submission, User } from "../types";
import { AppError, delay, nowIso, uid } from "./base";

function me(): User {
  const s = store.getState();
  const user = s.users.find((u) => u.id === s.sessionUserId);
  if (!user) throw new AppError("unauthenticated", "Log in to continue.", 401);
  return user;
}

function findLesson(state: AppState, lessonId: string): { course: Course; lesson: Lesson } {
  for (const course of state.courses) {
    const lesson = allLessons(course).find((l) => l.id === lessonId);
    if (lesson) return { course, lesson };
  }
  throw new AppError("not_found", "Lesson not found.", 404);
}

function requireAccess(state: AppState, userId: string, courseId: string) {
  const e = state.enrolments.find((x) => x.userId === userId && x.courseId === courseId && isEnrolmentLive(x));
  if (!e) throw new AppError("no_access", "You don't have access to this course.", 403);
  return e;
}

/** A learning-path certificate when the learner bought that path and has now completed every course in it (FR-CERT-05). */
function issueLearningPathCertificates(d: AppState, user: User, doneLessons: Set<string>) {
  const bought = new Set(d.orders.filter((o) => o.userId === user.id && (o.status === "paid" || o.status === "partially_refunded")).flatMap((o) => o.items.filter((i) => i.type === "bundle").map((i) => i.id)));
  for (const bundle of d.bundles.filter((b) => b.isLearningPath && bought.has(b.id))) {
    const courses = d.courses.filter((c) => bundle.courseIds.includes(c.id));
    if (!courses.length || !courses.every((c) => allLessons(c).every((l) => doneLessons.has(l.id)))) continue;
    if (d.certificates.some((c) => c.userId === user.id && c.bundleId === bundle.id && c.status === "valid")) continue;
    d.certificates.push({
      id: uid("ct"), certificateNo: newCertificateNo(), userId: user.id, bundleId: bundle.id, recipientName: user.fullName, title: `${bundle.title} learning path`,
      hours: Math.round(courses.reduce((s, c) => s + courseMinutes(c), 0) / 6) / 10, type: "learning_path", issuedAt: nowIso(), status: "valid",
    });
    d.notifications.unshift({ id: uid("n"), userId: user.id, category: "learning", title: "Learning path certificate issued", body: `You completed ${bundle.title}.`, href: "/certificates", createdAt: nowIso(), read: false });
  }
}

/** Marks a lesson done inside a state change, then issues the certificate if the course is now complete (FR-CERT-01). */
function completeInDraft(d: AppState, user: User, course: Course, lesson: Lesson, positionSec?: number) {
  const existing = d.progress.find((p) => p.userId === user.id && p.lessonId === lesson.id);
  if (existing) {
    if (existing.status === "completed") return;
    existing.status = "completed";
    existing.completedAt = nowIso();
    if (positionSec !== undefined) existing.positionSec = positionSec;
  } else {
    d.progress.push({ userId: user.id, courseId: course.id, lessonId: lesson.id, status: "completed", positionSec: positionSec ?? 0, completedAt: nowIso() });
  }
  const done = new Set(d.progress.filter((p) => p.userId === user.id && p.courseId === course.id && p.status === "completed").map((p) => p.lessonId));
  const total = allLessons(course).length;
  const needed = Math.ceil((total * d.settings.certificate.minCompletionPct) / 100);
  if (total === 0 || allLessons(course).filter((l) => done.has(l.id)).length < needed) return;

  const enrolment = d.enrolments.find((e) => e.userId === user.id && e.courseId === course.id && isEnrolmentLive(e));
  if (enrolment && !enrolment.completedAt) enrolment.completedAt = nowIso();
  issueLearningPathCertificates(d, user, done);
  if (d.certificates.some((c) => c.userId === user.id && c.courseId === course.id && c.status === "valid")) return;
  d.certificates.push({
    id: uid("ct"), certificateNo: newCertificateNo(), userId: user.id, courseId: course.id, recipientName: user.fullName, title: course.title,
    hours: Math.max(1, Math.round(courseMinutes(course) / 6) / 10), type: "completion", issuedAt: nowIso(), status: "valid",
  });
  d.notifications.unshift({ id: uid("n"), userId: user.id, category: "learning", title: "Certificate issued", body: `Your certificate for ${course.title} is ready.`, href: "/certificates", createdAt: nowIso(), read: false });
  d.mailbox.unshift({ id: uid("m"), to: user.email, createdAt: nowIso(), subject: `Your certificate: ${course.title}`, body: "Congratulations on completing the course. Your certificate is ready in your account.", link: "/certificates" });
}

/** Saves the playback position. Past 90% the lesson counts as watched (FR-CRS-03). Returns true when this call completed it. */
export async function saveProgress(lessonId: string, positionSec: number): Promise<boolean> {
  if (API_MODE) {
    const { completed } = await api<{ completed: boolean }>("POST", `/api/learn/lessons/${lessonId}/progress`, { positionSec });
    if (completed) await loadMine();
    else mutate((d) => { const row = d.progress.find((p) => p.userId === d.sessionUserId && p.lessonId === lessonId); if (row && row.status !== "completed") row.positionSec = positionSec; });
    return completed;
  }
  const user = me();
  const { course, lesson } = findLesson(store.getState(), lessonId);
  requireAccess(store.getState(), user.id, course.id);
  const total = lesson.durationMin * 60;
  const finished = total > 0 && positionSec >= total * VIDEO_COMPLETE_AT;
  let completedNow = false;
  mutate((d) => {
    const row = d.progress.find((p) => p.userId === user.id && p.lessonId === lessonId);
    if (row?.status === "completed") return;
    if (finished) {
      completeInDraft(d, user, course, lesson, positionSec);
      completedNow = true;
    } else if (row) row.positionSec = positionSec;
    else d.progress.push({ userId: user.id, courseId: course.id, lessonId, status: "in_progress", positionSec });
  });
  return completedNow;
}

/** Manual "mark as complete" for reading, file and link lessons, and to undo it. */
export async function setLessonComplete(lessonId: string, complete: boolean): Promise<void> {
  if (API_MODE) return void (await api("PUT", `/api/learn/lessons/${lessonId}/complete`, { complete }), await loadMine());
  await delay(120);
  const user = me();
  const { course, lesson } = findLesson(store.getState(), lessonId);
  requireAccess(store.getState(), user.id, course.id);
  if (lesson.type === "quiz" || lesson.type === "assignment") throw new AppError("not_manual", "This lesson is completed by taking the quiz or submitting the assignment.", 422);
  mutate((d) => {
    if (complete) completeInDraft(d, user, course, lesson);
    else {
      const row = d.progress.find((p) => p.userId === user.id && p.lessonId === lessonId);
      if (row) {
        row.status = "in_progress";
        row.completedAt = undefined;
      }
    }
  });
}

export function scoreQuiz(quiz: Quiz, answers: Record<string, string[]>): number {
  const right = quiz.questions.filter((q) => {
    const given = [...(answers[q.id] ?? [])].sort();
    const want = [...q.correct].sort();
    return given.length === want.length && given.every((x, i) => x === want[i]);
  }).length;
  return Math.round((right / quiz.questions.length) * 100);
}

export async function submitQuiz(quizId: string, answers: Record<string, string[]>): Promise<QuizAttempt> {
  if (API_MODE) {
    // The reply carries the quiz with its answers, which the result screen shows.
    const r = await api<{ attempt: QuizAttempt; quiz: Quiz }>("POST", `/api/learn/quizzes/${quizId}/attempts`, { answers });
    mutate((d) => { d.quizzes = [...d.quizzes.filter((q) => q.id !== quizId), r.quiz]; });
    await loadMine();
    return r.attempt;
  }
  await delay();
  const user = me();
  const state = store.getState();
  const quiz = state.quizzes.find((q) => q.id === quizId);
  if (!quiz) throw new AppError("not_found", "Quiz not found.", 404);
  requireAccess(state, user.id, quiz.courseId);
  if (quiz.questions.some((q) => !(answers[q.id]?.length))) throw new AppError("incomplete", "Answer every question before submitting.", 422);
  const scorePct = scoreQuiz(quiz, answers);
  const attempt: QuizAttempt = { id: uid("qa"), userId: user.id, quizId, courseId: quiz.courseId, answers, scorePct, passed: scorePct >= quiz.passPct, createdAt: nowIso() };
  mutate((d) => {
    d.quizAttempts.push(attempt);
    if (attempt.passed) {
      const { course, lesson } = findLesson(d, quiz.lessonId);
      completeInDraft(d, user, course, lesson);
    }
  });
  return attempt;
}

const ALLOWED_FILES = /\.(pdf|docx?|xlsx?|pptx?|zip|txt)$/i;

export async function submitAssignment(assignmentId: string, input: { text: string; fileName?: string; fileSizeBytes?: number; file?: File }): Promise<Submission> {
  if (API_MODE) {
    const form = new FormData();
    form.set("text", input.text);
    if (input.file) form.set("file", input.file);
    const { submission } = await apiForm<{ submission: Submission }>(`/api/learn/assignments/${assignmentId}/submission`, form);
    await loadMine();
    return submission;
  }
  await delay(300);
  const user = me();
  const state = store.getState();
  const assignment = state.assignments.find((a) => a.id === assignmentId);
  if (!assignment) throw new AppError("not_found", "Assignment not found.", 404);
  requireAccess(state, user.id, assignment.courseId);
  const text = input.text.trim();
  if (text.length < 20) throw new AppError("too_short", "Write at least a few sentences (20 characters).", 422);
  if (input.fileName && !ALLOWED_FILES.test(input.fileName)) throw new AppError("bad_file", "Attach a PDF, Word, Excel, PowerPoint, text or ZIP file.", 422);
  if (input.fileSizeBytes && input.fileSizeBytes > assignment.maxMb * 1024 * 1024) throw new AppError("file_too_big", `The file is larger than ${assignment.maxMb} MB.`, 422);
  const current = state.submissions.find((s) => s.assignmentId === assignmentId && s.userId === user.id);
  if (current?.status === "graded") throw new AppError("already_graded", "This assignment is already graded.", 409);

  const submission: Submission = { id: current?.id ?? uid("sub"), assignmentId, courseId: assignment.courseId, userId: user.id, text, fileName: input.fileName, status: "submitted", submittedAt: nowIso() };
  mutate((d) => {
    d.submissions = d.submissions.filter((s) => s.id !== submission.id);
    d.submissions.push(submission);
    const { course, lesson } = findLesson(d, assignment.lessonId);
    completeInDraft(d, user, course, lesson);
  });
  return submission;
}

export const REVIEW_MIN_PROGRESS_PCT = 25;

/** One review per learner per course, editable (FR-REV-01..03). Needs some progress first. */
export async function saveReview(input: { courseId: string; rating: number; text: string }): Promise<Review> {
  if (API_MODE) {
    const { review } = await api<{ review: Review }>("PUT", "/api/learn/reviews", input);
    await Promise.all([loadMine(), loadPublic({ silent: true })]); // the course rating changed
    return review;
  }
  await delay(250);
  const user = me();
  const state = store.getState();
  const course = state.courses.find((c) => c.id === input.courseId);
  if (!course) throw new AppError("not_found", "Course not found.", 404);
  requireAccess(state, user.id, course.id);
  const lessons = allLessons(course);
  const done = state.progress.filter((p) => p.userId === user.id && p.courseId === course.id && p.status === "completed").length;
  if (lessons.length && (done / lessons.length) * 100 < REVIEW_MIN_PROGRESS_PCT) throw new AppError("too_early", `Complete at least ${REVIEW_MIN_PROGRESS_PCT}% of the course before reviewing it.`, 403);
  if (!(input.rating >= 1 && input.rating <= 5)) throw new AppError("rating_required", "Choose a star rating.", 422);
  const text = input.text.trim();
  if (text.length < 10) throw new AppError("too_short", "Write at least a sentence (10 characters).", 422);

  const previous = state.reviews.find((r) => r.courseId === course.id && r.userId === user.id);
  const review: Review = { id: previous?.id ?? uid("rv"), courseId: course.id, userId: user.id, authorName: user.fullName, rating: input.rating, text, createdAt: previous?.createdAt ?? nowIso(), reply: previous?.reply, status: "visible" };
  mutate((d) => {
    d.reviews = d.reviews.filter((r) => r.id !== review.id);
    d.reviews.unshift(review);
    const c = d.courses.find((x) => x.id === course.id);
    if (c) {
      const total = c.rating * c.ratingCount - (previous?.rating ?? 0) + input.rating;
      c.ratingCount += previous ? 0 : 1;
      c.rating = Math.round((total / c.ratingCount) * 10) / 10;
    }
  });
  return review;
}
