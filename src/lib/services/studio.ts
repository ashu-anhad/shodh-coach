import { api, loadGrading, loadMentorDesk, loadPublic, loadStudioLive, refreshStudio } from "../api/client";
import { API_MODE } from "../api/mode";
import { can } from "../permissions";
import { allLessons } from "../selectors";
import { type CourseAction, checkCourseAction, checkCourseDelete, needsReadiness, nextStatus } from "../courseLifecycle";
import { courseReadiness, canEditCourse, rubricGrade, slugify } from "../studio";
import { checkAssignment, checkCourseDetails, checkCurriculum, checkNewCourse, checkQuiz } from "../studioRules";
import { checkMeetingUrl } from "../support";
import { isYouTubeId } from "../youtube";
import { mutate, store } from "../store";
import type { AppState, Assignment, Course, Lesson, Mentor, Quiz, Section, SessionType, User } from "../types";
import { AppError, delay, nowIso, uid } from "./base";
import { autoRefundInDraft } from "./refunds";

function me(permission?: string | string[]): User {
  const s = store.getState();
  const user = s.users.find((u) => u.id === s.sessionUserId);
  if (!user) throw new AppError("unauthenticated", "Log in to continue.", 401);
  const need = permission === undefined ? [] : Array.isArray(permission) ? permission : [permission];
  if (need.length && !need.some((p) => can(user, p))) throw new AppError("forbidden", "You don't have permission to do this.", 403);
  return user;
}

function editableCourse(user: User, courseId: string): Course {
  const course = store.getState().courses.find((c) => c.id === courseId);
  if (!course) throw new AppError("not_found", "Course not found.", 404);
  if (!canEditCourse(user, course)) throw new AppError("forbidden", "You can only edit your own courses.", 403);
  return course;
}

// ---- Courses ----

const hueOf = (s: string) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 0) % 360;

export interface NewCourse { title: string; instructorId?: string; stageId?: number; categoryId?: string; pricePaise?: number }

export async function createCourse(input: NewCourse): Promise<Course> {
  if (API_MODE) {
    const { id } = await api<{ id: string }>("POST", "/api/studio/courses", input);
    await refreshStudio();
    return store.getState().courses.find((c) => c.id === id)!;
  }
  await delay(250);
  const user = me(["course.manage_own", "course.manage"]);
  const title = input.title.trim();
  checkNewCourse(input);
  const state = store.getState();
  const n = state.courses.length;
  const id = `c${String(n).padStart(2, "0")}-${Math.random().toString(36).slice(2, 5)}`;
  let slug = slugify(title);
  while (state.courses.some((c) => c.slug === slug)) slug = `${slugify(title)}-${Math.random().toString(36).slice(2, 5)}`;
  const course: Course = {
    id, slug, title, subtitle: "", description: "", outcomes: [], audience: [], prerequisites: [], faqs: [], type: "self_paced", level: "beginner", language: "English",
    stageId: input.stageId ?? 1, categoryId: input.categoryId || (state.categories[0]?.id ?? ""), tools: [], instructorIds: [input.instructorId && can(user, "course.manage") ? input.instructorId : user.id], pricePaise: input.pricePaise ?? 0, gstRateBp: 1800, accessDays: 365, status: "draft",
    publishedAt: nowIso(), rating: 0, ratingCount: 0, enrolmentCount: 0, hue: hueOf(title), badges: [], sections: [{ id: uid("sec"), title: "Section 1", lessons: [] }],
  };
  mutate((d) => {
    d.courses.push(course);
    d.audit.unshift({ id: uid("a"), actorId: user.id, action: "course.created", entity: `Course ${id}`, detail: `Created draft “${title}”`, createdAt: nowIso() });
  });
  return course;
}

export type CourseDetailsPatch = Partial<Pick<Course, "title" | "subtitle" | "description" | "outcomes" | "audience" | "prerequisites" | "faqs" | "type" | "level" | "language" | "stageId" | "categoryId" | "tools" | "instructorIds" | "pricePaise" | "compareAtPaise" | "saleEndsAt" | "accessDays" | "hue" | "slug" | "seoTitle" | "seoDescription">>;

/** Saves details, pricing and SEO. Prices are whole paise and include GST. */
export async function updateCourse(courseId: string, patch: CourseDetailsPatch): Promise<void> {
  if (API_MODE) return void (await api("PUT", `/api/studio/courses/${courseId}`, patch), await refreshStudio());
  await delay(200);
  const user = me();
  const course = editableCourse(user, courseId);
  const next = { ...course, ...patch };
  checkCourseDetails(next, { slugChanged: patch.slug !== undefined, slugTaken: store.getState().courses.some((c) => c.slug === next.slug && c.id !== courseId) });
  mutate((d) => {
    const c = d.courses.find((x) => x.id === courseId);
    if (c) Object.assign(c, patch);
  });
}

function reconcileAssessments(d: AppState, course: Course) {
  const lessons = allLessons(course);
  for (const l of lessons) {
    if (l.type === "quiz") {
      l.quizId = l.quizId ?? `qz-${l.id}`;
      if (!d.quizzes.some((q) => q.id === l.quizId)) d.quizzes.push({ id: l.quizId, courseId: course.id, lessonId: l.id, title: l.title, passPct: 60, questions: [] });
    }
    if (l.type === "assignment") {
      l.assignmentId = l.assignmentId ?? `as-${l.id}`;
      if (!d.assignments.some((a) => a.id === l.assignmentId)) d.assignments.push({ id: l.assignmentId, courseId: course.id, lessonId: l.id, title: l.title, brief: "Describe the task for your learners.", rubric: ["Clear and complete", "Reasons given"], maxMb: 10 });
    }
  }
  const ids = new Set(lessons.map((l) => l.id));
  d.quizzes = d.quizzes.filter((q) => q.courseId !== course.id || ids.has(q.lessonId));
  d.assignments = d.assignments.filter((a) => a.courseId !== course.id || ids.has(a.lessonId));
  for (const q of d.quizzes) if (q.courseId === course.id) q.title = lessons.find((l) => l.id === q.lessonId)?.title ?? q.title;
  for (const a of d.assignments) if (a.courseId === course.id) a.title = lessons.find((l) => l.id === a.lessonId)?.title ?? a.title;
}

/** Saves the whole curriculum (order, sections, lessons). Quiz and assignment lessons get their content records. */
export async function saveCurriculum(courseId: string, sections: Section[]): Promise<void> {
  if (API_MODE) return void (await api("PUT", `/api/studio/courses/${courseId}/curriculum`, { sections }), await refreshStudio());
  await delay(250);
  const user = me();
  editableCourse(user, courseId);
  checkCurriculum(sections);
  mutate((d) => {
    const c = d.courses.find((x) => x.id === courseId)!;
    c.sections = structuredClone(sections);
    reconcileAssessments(d, c);
  });
}

export const newLesson = (type: Lesson["type"] = "video"): Lesson => ({ id: uid("ls"), title: "New lesson", type, durationMin: type === "video" ? 8 : type === "quiz" ? 10 : 5, isPreview: false });
export const newSection = (): Section => ({ id: uid("sec"), title: "New section", lessons: [] });

export type { CourseAction } from "../courseLifecycle";

const NOTIFY: Partial<Record<CourseAction, string>> = { approve: "Your course was published", reject: "Your course needs changes", publish: "Your course was published", unpublish: "Your course was unlisted", archive: "Your course was archived" };

/** Moves a course through its lifecycle (`src/lib/courseLifecycle.ts`): submit, withdraw, approve, send back, publish, unlist, archive, restore. */
export async function setCourseStatus(courseId: string, action: CourseAction, note?: string): Promise<void> {
  if (API_MODE) return void (await api("POST", `/api/studio/courses/${courseId}/status`, { action, note }), await refreshStudio());
  await delay(250);
  const user = me(["course.manage_own", "course.manage"]);
  const state = store.getState();
  const course = editableCourse(user, courseId);
  const who = { manage: can(user, "course.manage"), team: course.instructorIds.includes(user.id) };
  checkCourseAction(course.status, action, who, { note, problems: needsReadiness(action) ? courseReadiness(state, course).problems : [] });
  mutate((d) => {
    const c = d.courses.find((x) => x.id === courseId)!;
    c.status = nextStatus(action);
    if (c.status === "published") { c.publishedAt = nowIso(); c.reviewNote = undefined; }
    if (action === "submit") c.reviewNote = undefined;
    if (action === "reject") c.reviewNote = note?.trim();
    d.audit.unshift({ id: uid("a"), actorId: user.id, action: `course.${action}`, entity: `Course ${c.id}`, detail: `${c.title}${note ? `: ${note}` : ""}`, createdAt: nowIso() });
    const title = NOTIFY[action];
    if (title) for (const inst of c.instructorIds.filter((id) => id !== user.id)) d.notifications.unshift({ id: uid("n"), userId: inst, category: "learning", title, body: action === "reject" ? (note ?? "") : c.title, href: `/studio/courses/${c.id}`, createdAt: nowIso(), read: false });
  });
}

/** Deletes a draft (or, for a manager, an archived course) that nobody has joined, bought or bundled. */
export async function deleteCourse(courseId: string): Promise<void> {
  if (API_MODE) return void (await api("DELETE", `/api/studio/courses/${courseId}`), await refreshStudio());
  await delay(250);
  const user = me(["course.manage_own", "course.manage"]);
  const s = store.getState();
  const course = editableCourse(user, courseId);
  checkCourseDelete(course.status, { manage: can(user, "course.manage"), team: course.instructorIds.includes(user.id) }, {
    enrolments: s.enrolments.filter((e) => e.courseId === courseId).length,
    orders: s.orders.filter((o) => o.items.some((i) => i.type === "course" && i.id === courseId)).length,
    certificates: s.certificates.filter((c) => c.courseId === courseId).length,
    bundles: s.bundles.filter((b) => b.courseIds.includes(courseId)).length,
  });
  mutate((d) => {
    d.courses = d.courses.filter((c) => c.id !== courseId);
    d.quizzes = d.quizzes.filter((q) => q.courseId !== courseId);
    d.assignments = d.assignments.filter((a) => a.courseId !== courseId);
    d.reviews = d.reviews.filter((r) => r.courseId !== courseId);
    d.announcements = d.announcements.filter((a) => a.courseId !== courseId);
    for (const r of d.resources) if (r.courseId === courseId) r.courseId = undefined;
    d.audit.unshift({ id: uid("a"), actorId: user.id, action: "course.deleted", entity: `Course ${courseId}`, detail: `Deleted “${course.title}”`, createdAt: nowIso() });
  });
}

/** Copies a course as a new draft. Videos and lesson files are not copied; the copy lists them as missing. */
export async function duplicateCourse(courseId: string): Promise<Course> {
  if (API_MODE) {
    const { id } = await api<{ id: string }>("POST", `/api/studio/courses/${courseId}/duplicate`);
    await refreshStudio();
    return store.getState().courses.find((c) => c.id === id)!;
  }
  await delay(250);
  const user = me(["course.manage_own", "course.manage"]);
  const src = editableCourse(user, courseId);
  const s = store.getState();
  const title = `Copy of ${src.title}`.slice(0, 200);
  let slug = slugify(title);
  while (s.courses.some((c) => c.slug === slug)) slug = `${slugify(title)}-${Math.random().toString(36).slice(2, 5)}`;
  const id = `c${String(s.courses.length).padStart(2, "0")}-${Math.random().toString(36).slice(2, 5)}`;
  const quizzes: Quiz[] = [];
  const assignments: Assignment[] = [];
  const sections: Section[] = src.sections.map((sec) => ({
    id: uid("sec"), title: sec.title,
    lessons: sec.lessons.map((l) => {
      const lessonId = uid("ls");
      const { quizId, assignmentId } = l;
      const copy: Lesson = { ...structuredClone(l), id: lessonId, fileName: undefined, liveSessionId: undefined, quizId: undefined, assignmentId: undefined };
      if (l.type === "quiz") {
        const q = s.quizzes.find((x) => x.id === quizId);
        copy.quizId = `qz-${lessonId}`;
        quizzes.push({ id: copy.quizId, courseId: id, lessonId, title: l.title, passPct: q?.passPct ?? 60, questions: structuredClone(q?.questions ?? []) });
      }
      if (l.type === "assignment") {
        const a = s.assignments.find((x) => x.id === assignmentId);
        copy.assignmentId = `as-${lessonId}`;
        assignments.push({ id: copy.assignmentId, courseId: id, lessonId, title: l.title, brief: a?.brief ?? "Describe the task for your learners.", rubric: [...(a?.rubric ?? ["Clear and complete"])], maxMb: a?.maxMb ?? 10 });
      }
      return copy;
    }),
  }));
  const course: Course = {
    ...structuredClone(src), id, slug, title, sections, status: "draft", publishedAt: nowIso(), reviewNote: undefined, rating: 0, ratingCount: 0, enrolmentCount: 0, badges: [],
    compareAtPaise: undefined, saleEndsAt: undefined, seoTitle: undefined, seoDescription: undefined,
  };
  mutate((d) => {
    d.courses.push(course);
    d.quizzes.push(...quizzes);
    d.assignments.push(...assignments);
    d.audit.unshift({ id: uid("a"), actorId: user.id, action: "course.created", entity: `Course ${id}`, detail: `Copied from “${src.title}” (${courseId})`, createdAt: nowIso() });
  });
  return course;
}

// ---- Quizzes and assignments ----

export async function saveQuiz(quiz: Quiz): Promise<void> {
  if (API_MODE) {
    const { id, ...body } = quiz;
    return void (await api("PUT", `/api/studio/quizzes/${id}`, body), await refreshStudio());
  }
  await delay(200);
  const user = me();
  editableCourse(user, quiz.courseId);
  checkQuiz(quiz);
  mutate((d) => {
    const i = d.quizzes.findIndex((x) => x.id === quiz.id);
    if (i >= 0) d.quizzes[i] = structuredClone(quiz);
  });
}

export async function saveAssignment(a: Assignment): Promise<void> {
  if (API_MODE) {
    const { id, ...body } = a;
    return void (await api("PUT", `/api/studio/assignments/${id}`, body), await refreshStudio());
  }
  await delay(200);
  const user = me();
  editableCourse(user, a.courseId);
  checkAssignment(a);
  mutate((d) => {
    const i = d.assignments.findIndex((x) => x.id === a.id);
    if (i >= 0) d.assignments[i] = { ...a, rubric: a.rubric.filter((r) => r.trim()) };
  });
}

// ---- Live sessions ----

export async function saveSession(input: {
  id?: string; title: string; description: string; type: SessionType; startsAt: string; durationMin: number; capacity?: number;
  access: "public" | "registered" | "course" | "paid"; courseId?: string; stageId?: number; pricePaise?: number; hostIds?: string[]; joinUrl?: string;
  /** The YouTube Live video id; "" removes it; left out, an edit keeps the one it has. */
  youtubeId?: string;
}): Promise<string> {
  if (API_MODE) {
    const { id: saved } = await api<{ id: string }>(input.id ? "PUT" : "POST", input.id ? `/api/studio/live/${input.id}` : "/api/studio/live", { ...input, id: undefined });
    await Promise.all([loadStudioLive(), loadPublic({ silent: true })]);
    return saved;
  }
  await delay(250);
  const user = me(["session.manage_own", "session.manage"]);
  const state = store.getState();
  const existing = input.id ? state.sessions.find((s) => s.id === input.id) : undefined;
  if (existing && !can(user, "session.manage") && !existing.hostIds.includes(user.id)) throw new AppError("forbidden", "You can only edit your own sessions.", 403);
  if (input.title.trim().length < 5) throw new AppError("title_required", "Give the session a title of at least 5 characters.", 422);
  if (!input.startsAt || Number.isNaN(new Date(input.startsAt).getTime())) throw new AppError("start_required", "Choose the start date and time.", 422);
  if (!existing && new Date(input.startsAt).getTime() < Date.now()) throw new AppError("past", "The start time is in the past.", 422);
  if (!Number.isInteger(input.durationMin) || input.durationMin < 15 || input.durationMin > 480) throw new AppError("duration", "The length must be between 15 and 480 minutes.", 422);
  if (input.capacity !== undefined && (input.capacity < 1 || (existing && input.capacity < existing.registered))) throw new AppError("capacity", existing ? `Capacity can't be lower than the ${existing.registered} people already registered.` : "Capacity must be at least 1.", 422);
  if (input.access === "course" && !input.courseId) throw new AppError("course_required", "Choose the course whose learners may join.", 422);
  if (input.access === "paid" && !(input.pricePaise && input.pricePaise > 0)) throw new AppError("price_required", "Set a ticket price above zero.", 422);
  const urlProblem = checkMeetingUrl(input.joinUrl ?? "");
  if (urlProblem) throw new AppError("join_url", urlProblem, 422);
  if (input.youtubeId && !isYouTubeId(input.youtubeId)) throw new AppError("youtube", "That is not a YouTube video link.", 422);
  const id = existing?.id ?? uid("s");
  let slug = existing?.slug ?? slugify(input.title);
  if (!existing) while (state.sessions.some((s) => s.slug === slug)) slug = `${slugify(input.title)}-${Math.random().toString(36).slice(2, 5)}`;
  mutate((d) => {
    const base = existing ?? { id, slug, registered: 0, joinUrl: `https://meet.example.com/shodhcoach-${id}`, status: "scheduled" as const, materials: [] };
    const s = { ...base, ...(input.joinUrl !== undefined && { joinUrl: input.joinUrl.trim() || base.joinUrl }), title: input.title.trim(), description: input.description.trim(), type: input.type, startsAt: input.startsAt, durationMin: input.durationMin, capacity: input.capacity, access: input.access, courseId: input.access === "course" ? input.courseId : undefined, stageId: input.stageId, pricePaise: input.access === "paid" ? input.pricePaise : undefined, hostIds: input.hostIds?.length ? input.hostIds : (existing?.hostIds ?? [user.id]),
      ...(input.youtubeId !== undefined && { youtubeId: input.youtubeId || undefined, hasStream: input.youtubeId ? true : undefined }) };
    const i = d.sessions.findIndex((x) => x.id === id);
    if (i >= 0) d.sessions[i] = s;
    else d.sessions.push(s);
    if (existing && existing.startsAt !== input.startsAt) {
      for (const r of d.registrations.filter((x) => x.sessionId === id && x.status === "registered")) d.mailbox.unshift({ id: uid("m"), to: r.email, createdAt: nowIso(), subject: `Time changed: ${s.title}`, body: `New start: ${new Date(input.startsAt).toUTCString()}.`, link: `/live/${s.slug}` });
    }
  });
  return id;
}

/** Cancels a session, tells registrants and refunds paid tickets (FR-INS-12). */
export async function cancelSession(sessionId: string): Promise<void> {
  if (API_MODE) return void (await api("POST", `/api/studio/live/${sessionId}/cancel`), await Promise.all([loadStudioLive(), loadPublic({ silent: true })]));
  await delay(250);
  const user = me(["session.manage_own", "session.manage"]);
  const s = store.getState().sessions.find((x) => x.id === sessionId);
  if (!s) throw new AppError("not_found", "Session not found.", 404);
  if (!can(user, "session.manage") && !s.hostIds.includes(user.id)) throw new AppError("forbidden", "You can only cancel your own sessions.", 403);
  if (s.status === "ended" || s.status === "cancelled") throw new AppError("bad_state", "This session is already over.", 409);
  mutate((d) => {
    const x = d.sessions.find((y) => y.id === sessionId)!;
    x.status = "cancelled";
    for (const r of d.registrations.filter((y) => y.sessionId === sessionId && (y.status === "registered" || y.status === "waitlist"))) {
      d.mailbox.unshift({ id: uid("m"), to: r.email, createdAt: nowIso(), subject: `Cancelled: ${x.title}`, body: "The session was cancelled. Paid tickets are refunded.", link: `/live/${x.slug}` });
      if (r.userId) {
        d.notifications.unshift({ id: uid("n"), userId: r.userId, category: "live", title: "Session cancelled", body: x.title, href: `/live/${x.slug}`, createdAt: nowIso(), read: false });
        const order = d.orders.find((o) => o.userId === r.userId && (o.status === "paid" || o.status === "partially_refunded") && o.items.some((i) => i.type === "session" && i.id === sessionId));
        if (order) autoRefundInDraft(d, order, `session:${sessionId}`, "The session was cancelled.");
      }
    }
  });
}

export async function markAttendance(registrationId: string, status: "attended" | "absent" | "registered"): Promise<void> {
  if (API_MODE) return void (await api("PUT", `/api/studio/registrations/${registrationId}`, { status }), await loadStudioLive());
  await delay(100);
  me(["session.manage_own", "session.manage"]);
  mutate((d) => {
    const r = d.registrations.find((x) => x.id === registrationId);
    if (r && r.status !== "cancelled" && r.status !== "waitlist") r.status = status;
  });
}

/** Marks the session finished and says whether a recording is attached (FR-LIVE-13). */
export async function endSession(sessionId: string, recordingAvailable: boolean): Promise<void> {
  if (API_MODE) return void (await api("POST", `/api/studio/live/${sessionId}/end`), await Promise.all([loadStudioLive(), loadPublic({ silent: true })])); // the recording follows its uploaded video
  await delay(200);
  const user = me(["session.manage_own", "session.manage"]);
  const s = store.getState().sessions.find((x) => x.id === sessionId);
  if (!s) throw new AppError("not_found", "Session not found.", 404);
  if (!can(user, "session.manage") && !s.hostIds.includes(user.id)) throw new AppError("forbidden", "You can only manage your own sessions.", 403);
  mutate((d) => {
    const x = d.sessions.find((y) => y.id === sessionId)!;
    x.status = "ended";
    x.recordingAvailable = recordingAvailable;
  });
}

// ---- Grading ----

/** Grades a submission with the rubric, or asks for a revision (FR-ASM-05, FR-INS-14). */
export async function gradeSubmission(submissionId: string, input: { scores: number[]; feedback: string; outcome: "graded" | "revision" }): Promise<void> {
  if (API_MODE) return void (await api("POST", `/api/studio/submissions/${submissionId}/grade`, input), await loadGrading());
  await delay(250);
  const user = me("assignment.grade");
  const state = store.getState();
  const sub = state.submissions.find((s) => s.id === submissionId);
  const assignment = state.assignments.find((a) => a.id === sub?.assignmentId);
  if (!sub || !assignment) throw new AppError("not_found", "Submission not found.", 404);
  const course = state.courses.find((c) => c.id === sub.courseId);
  if (course && !can(user, "course.manage") && !can(user, "doubt.answer") && !course.instructorIds.includes(user.id)) throw new AppError("forbidden", "This isn't one of your courses.", 403);
  if (input.scores.length !== assignment.rubric.length || input.scores.some((n) => !Number.isInteger(n) || n < 0 || n > 5)) throw new AppError("scores", "Score every criterion from 0 to 5.", 422);
  if (input.feedback.trim().length < 10) throw new AppError("feedback", "Write feedback of at least 10 characters.", 422);
  mutate((d) => {
    const s = d.submissions.find((x) => x.id === submissionId)!;
    s.status = input.outcome;
    s.grade = rubricGrade(input.scores);
    s.feedback = input.feedback.trim();
    s.gradedAt = nowIso();
    d.notifications.unshift({ id: uid("n"), userId: s.userId, category: "learning", title: input.outcome === "graded" ? "Your assignment was graded" : "Please revise your assignment", body: assignment.title, href: `/learn/${d.courses.find((c) => c.id === s.courseId)?.slug}/${assignment.lessonId}`, createdAt: nowIso(), read: false });
  });
}

// ---- Announcements ----

export async function postAnnouncement(input: { courseId: string; title: string; body: string }): Promise<void> {
  if (API_MODE) {
    await api("POST", `/api/studio/courses/${input.courseId}/announcements`, { title: input.title, body: input.body });
    mutate((d) => { d.announcements.unshift({ id: uid("an"), courseId: input.courseId, authorId: d.sessionUserId ?? "", title: input.title.trim(), body: input.body.trim(), createdAt: nowIso() }); }); // shown in the studio list at once
    return;
  }
  await delay(250);
  const user = me();
  const course = editableCourse(user, input.courseId);
  if (input.title.trim().length < 3) throw new AppError("title_required", "Add a title.", 422);
  if (input.body.trim().length < 10) throw new AppError("body_required", "Write the announcement (10 characters or more).", 422);
  mutate((d) => {
    d.announcements.unshift({ id: uid("an"), courseId: course.id, authorId: user.id, title: input.title.trim(), body: input.body.trim(), createdAt: nowIso() });
    const ids = new Set(d.enrolments.filter((e) => e.courseId === course.id && e.status === "active").map((e) => e.userId));
    for (const userId of ids) d.notifications.unshift({ id: uid("n"), userId, category: "learning", title: `${course.title}: ${input.title.trim()}`, body: input.body.trim().slice(0, 100), href: `/learn/${course.slug}`, createdAt: nowIso(), read: false });
  });
}

// ---- Mentoring ----

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

/** A mentor's weekly hours, buffer, daily limit and prices (FR-INS-16). */
export async function saveAvailability(patch: Pick<Mentor, "weekly" | "bufferMin" | "maxPerDay" | "price30Paise" | "price60Paise"> & { meetingUrl?: string }): Promise<void> {
  if (API_MODE) return void (await api("PUT", "/api/studio/mentoring/availability", patch), await Promise.all([loadMentorDesk(), loadPublic({ silent: true })]));
  await delay(200);
  const user = me("mentoring.manage_own");
  if (!store.getState().mentors.some((m) => m.userId === user.id)) throw new AppError("not_mentor", "You are not set up as a mentor.", 403);
  for (const w of patch.weekly) {
    if (!HHMM.test(w.start) || !HHMM.test(w.end) || w.start >= w.end) throw new AppError("hours", "Each availability window needs a start time before its end time.", 422);
  }
  const byDay = new Map<number, typeof patch.weekly>();
  for (const w of patch.weekly) byDay.set(w.weekday, [...(byDay.get(w.weekday) ?? []), w]);
  for (const list of byDay.values()) {
    const s = [...list].sort((a, b) => a.start.localeCompare(b.start));
    for (let i = 1; i < s.length; i++) if (s[i].start < s[i - 1].end) throw new AppError("overlap", "Two windows on the same day overlap.", 422);
  }
  if (patch.bufferMin < 0 || patch.bufferMin > 60) throw new AppError("buffer", "The buffer must be between 0 and 60 minutes.", 422);
  if (patch.maxPerDay < 1 || patch.maxPerDay > 8) throw new AppError("max", "Sessions per day must be between 1 and 8.", 422);
  if (patch.price30Paise < 0 || patch.price60Paise < 0) throw new AppError("price", "Prices can't be negative.", 422);
  const urlProblem = checkMeetingUrl(patch.meetingUrl ?? "");
  if (urlProblem) throw new AppError("meeting_url", urlProblem, 422);
  mutate((d) => {
    const m = d.mentors.find((x) => x.userId === user.id);
    if (m) Object.assign(m, patch);
  });
}

export async function markNoShow(bookingId: string): Promise<void> {
  if (API_MODE) return void (await api("POST", `/api/studio/bookings/${bookingId}/no-show`), await loadMentorDesk());
  await delay(120);
  const user = me("mentoring.manage_own");
  mutate((d) => {
    const b = d.bookings.find((x) => x.id === bookingId && x.mentorId === user.id);
    if (b && b.status === "booked") b.status = "no_show";
  });
}
