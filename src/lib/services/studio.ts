import { can } from "../permissions";
import { allLessons } from "../selectors";
import { courseReadiness, canEditCourse, rubricGrade, slugify } from "../studio";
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

export async function createCourse(input: { title: string; instructorId?: string }): Promise<Course> {
  await delay(250);
  const user = me(["course.manage_own", "course.manage"]);
  const title = input.title.trim();
  if (title.length < 5) throw new AppError("title_required", "Give the course a title of at least 5 characters.", 422);
  const state = store.getState();
  const n = state.courses.length;
  const id = `c${String(n).padStart(2, "0")}-${Math.random().toString(36).slice(2, 5)}`;
  let slug = slugify(title);
  while (state.courses.some((c) => c.slug === slug)) slug = `${slugify(title)}-${Math.random().toString(36).slice(2, 5)}`;
  const course: Course = {
    id, slug, title, subtitle: "", description: "", outcomes: [], audience: [], prerequisites: [], faqs: [], type: "self_paced", level: "beginner", language: "English",
    stageId: 1, categoryId: state.categories[0]?.id ?? "", tools: [], instructorIds: [input.instructorId ?? user.id], pricePaise: 0, gstRateBp: 1800, accessDays: 365, status: "draft",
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
  await delay(200);
  const user = me();
  const course = editableCourse(user, courseId);
  const next = { ...course, ...patch };
  if (next.title.trim().length < 5) throw new AppError("title_required", "The title needs at least 5 characters.", 422);
  if (!Number.isInteger(next.pricePaise) || next.pricePaise < 0) throw new AppError("bad_price", "The price must be zero or more.", 422);
  if (next.compareAtPaise !== undefined && next.compareAtPaise <= next.pricePaise) throw new AppError("bad_compare", "The original price must be higher than the sale price. Leave it empty for no sale.", 422);
  if (next.saleEndsAt && !next.compareAtPaise) throw new AppError("sale_needs_price", "Add the original price to run a sale.", 422);
  if (next.accessDays !== null && next.accessDays !== undefined && next.accessDays < 1) throw new AppError("bad_access", "Access must be at least 1 day, or lifetime.", 422);
  if (patch.slug !== undefined) {
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(next.slug)) throw new AppError("bad_slug", "The web address can only use lowercase letters, numbers and hyphens.", 422);
    if (store.getState().courses.some((c) => c.slug === next.slug && c.id !== courseId)) throw new AppError("slug_taken", "That web address is already used by another course.", 409);
  }
  if (next.seoTitle && next.seoTitle.length > 70) throw new AppError("seo_title", "Keep the SEO title under 70 characters.", 422);
  if (next.seoDescription && next.seoDescription.length > 160) throw new AppError("seo_desc", "Keep the SEO description under 160 characters.", 422);
  if (next.instructorIds.length === 0) throw new AppError("instructor_required", "A course needs at least one instructor.", 422);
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
  await delay(250);
  const user = me();
  editableCourse(user, courseId);
  if (sections.length === 0) throw new AppError("no_sections", "Keep at least one section.", 422);
  const seen = new Set<string>();
  for (const s of sections) {
    if (s.title.trim().length < 2) throw new AppError("section_title", "Every section needs a title.", 422);
    for (const l of s.lessons) {
      if (l.title.trim().length < 2) throw new AppError("lesson_title", "Every lesson needs a title.", 422);
      if (seen.has(l.id)) throw new AppError("duplicate", "A lesson appears twice.", 422);
      seen.add(l.id);
      if (!Number.isFinite(l.durationMin) || l.durationMin < 0 || l.durationMin > 600) throw new AppError("duration", `“${l.title}”: the length must be between 0 and 600 minutes.`, 422);
      if (l.dripDays !== undefined && (l.dripDays < 0 || !Number.isInteger(l.dripDays))) throw new AppError("drip", `“${l.title}”: release days must be a whole number of 0 or more.`, 422);
      if (l.type === "link" && l.url && !/^https?:\/\//.test(l.url)) throw new AppError("url", `“${l.title}”: the link must start with http:// or https://.`, 422);
    }
  }
  mutate((d) => {
    const c = d.courses.find((x) => x.id === courseId)!;
    c.sections = structuredClone(sections);
    reconcileAssessments(d, c);
  });
}

export const newLesson = (type: Lesson["type"] = "video"): Lesson => ({ id: uid("ls"), title: "New lesson", type, durationMin: type === "video" ? 8 : type === "quiz" ? 10 : 5, isPreview: false });
export const newSection = (): Section => ({ id: uid("sec"), title: "New section", lessons: [] });

export type CourseAction = "submit" | "approve" | "reject" | "unpublish" | "archive";

/** Submit for review (owner), then a content manager approves, rejects or unpublishes (FR-INS-09). */
export async function setCourseStatus(courseId: string, action: CourseAction, note?: string): Promise<void> {
  await delay(250);
  const user = me();
  const state = store.getState();
  const course = state.courses.find((c) => c.id === courseId);
  if (!course) throw new AppError("not_found", "Course not found.", 404);
  if (action === "submit") {
    editableCourse(user, courseId);
    if (course.status !== "draft") throw new AppError("bad_state", "Only a draft can be submitted for review.", 409);
    const r = courseReadiness(state, course);
    if (!r.ok) throw new AppError("not_ready", `Not ready yet: ${r.problems[0]}`, 422);
  } else {
    me("course.manage");
    if (action === "approve" && course.status !== "in_review") throw new AppError("bad_state", "Only a course in review can be approved.", 409);
    if (action === "reject" && course.status !== "in_review") throw new AppError("bad_state", "Only a course in review can be sent back.", 409);
    if (action === "reject" && (note?.trim().length ?? 0) < 5) throw new AppError("note_required", "Tell the instructor what to fix (5 characters or more).", 422);
    if (action === "unpublish" && course.status !== "published") throw new AppError("bad_state", "Only a published course can be unpublished.", 409);
  }
  mutate((d) => {
    const c = d.courses.find((x) => x.id === courseId)!;
    if (action === "submit") { c.status = "in_review"; c.reviewNote = undefined; }
    if (action === "approve") { c.status = "published"; c.publishedAt = nowIso(); c.reviewNote = undefined; }
    if (action === "reject") { c.status = "draft"; c.reviewNote = note?.trim(); }
    if (action === "unpublish") c.status = "unlisted";
    if (action === "archive") c.status = "archived";
    d.audit.unshift({ id: uid("a"), actorId: user.id, action: `course.${action}`, entity: `Course ${c.id}`, detail: `${c.title}${note ? `: ${note}` : ""}`, createdAt: nowIso() });
    if (action === "approve" || action === "reject") for (const inst of c.instructorIds) d.notifications.unshift({ id: uid("n"), userId: inst, category: "learning", title: action === "approve" ? "Your course was published" : "Your course needs changes", body: action === "approve" ? c.title : (note ?? ""), href: `/studio/courses/${c.id}`, createdAt: nowIso(), read: false });
  });
}

// ---- Quizzes and assignments ----

export async function saveQuiz(quiz: Quiz): Promise<void> {
  await delay(200);
  const user = me();
  editableCourse(user, quiz.courseId);
  if (quiz.passPct < 1 || quiz.passPct > 100) throw new AppError("pass_mark", "The pass mark must be between 1 and 100.", 422);
  for (const [i, q] of quiz.questions.entries()) {
    if (q.text.trim().length < 3) throw new AppError("question", `Question ${i + 1} needs text.`, 422);
    if (q.options.length < 2 || q.options.some((o) => !o.text.trim())) throw new AppError("options", `Question ${i + 1} needs at least two options, all filled in.`, 422);
    if (q.correct.length === 0) throw new AppError("correct", `Question ${i + 1} needs a correct answer.`, 422);
    if (q.type !== "multi" && q.correct.length > 1) throw new AppError("correct", `Question ${i + 1} can have only one correct answer.`, 422);
  }
  mutate((d) => {
    const i = d.quizzes.findIndex((x) => x.id === quiz.id);
    if (i >= 0) d.quizzes[i] = structuredClone(quiz);
  });
}

export async function saveAssignment(a: Assignment): Promise<void> {
  await delay(200);
  const user = me();
  editableCourse(user, a.courseId);
  if (a.brief.trim().length < 20) throw new AppError("brief", "Describe the task in at least 20 characters.", 422);
  if (a.rubric.filter((r) => r.trim()).length < 1) throw new AppError("rubric", "Add at least one marking criterion.", 422);
  if (a.maxMb < 1 || a.maxMb > 25) throw new AppError("size", "The file limit must be between 1 and 25 MB.", 422);
  mutate((d) => {
    const i = d.assignments.findIndex((x) => x.id === a.id);
    if (i >= 0) d.assignments[i] = { ...a, rubric: a.rubric.filter((r) => r.trim()) };
  });
}

// ---- Live sessions ----

export async function saveSession(input: {
  id?: string; title: string; description: string; type: SessionType; startsAt: string; durationMin: number; capacity?: number;
  access: "public" | "registered" | "course" | "paid"; courseId?: string; stageId?: number; pricePaise?: number; hostIds?: string[];
}): Promise<string> {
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
  const id = existing?.id ?? uid("s");
  let slug = existing?.slug ?? slugify(input.title);
  if (!existing) while (state.sessions.some((s) => s.slug === slug)) slug = `${slugify(input.title)}-${Math.random().toString(36).slice(2, 5)}`;
  mutate((d) => {
    const base = existing ?? { id, slug, registered: 0, joinUrl: `https://meet.example.com/shodhcoach-${id}`, status: "scheduled" as const, materials: [] };
    const s = { ...base, title: input.title.trim(), description: input.description.trim(), type: input.type, startsAt: input.startsAt, durationMin: input.durationMin, capacity: input.capacity, access: input.access, courseId: input.access === "course" ? input.courseId : undefined, stageId: input.stageId, pricePaise: input.access === "paid" ? input.pricePaise : undefined, hostIds: input.hostIds?.length ? input.hostIds : (existing?.hostIds ?? [user.id]) };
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
  await delay(100);
  me(["session.manage_own", "session.manage"]);
  mutate((d) => {
    const r = d.registrations.find((x) => x.id === registrationId);
    if (r && r.status !== "cancelled" && r.status !== "waitlist") r.status = status;
  });
}

/** Marks the session finished and says whether a recording is attached (FR-LIVE-13). */
export async function endSession(sessionId: string, recordingAvailable: boolean): Promise<void> {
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
export async function saveAvailability(patch: Pick<Mentor, "weekly" | "bufferMin" | "maxPerDay" | "price30Paise" | "price60Paise">): Promise<void> {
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
  mutate((d) => {
    const m = d.mentors.find((x) => x.userId === user.id);
    if (m) Object.assign(m, patch);
  });
}

export async function markNoShow(bookingId: string): Promise<void> {
  await delay(120);
  const user = me("mentoring.manage_own");
  mutate((d) => {
    const b = d.bookings.find((x) => x.id === bookingId && x.mentorId === user.id);
    if (b && b.status === "booked") b.status = "no_show";
  });
}
