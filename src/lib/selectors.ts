import type { AppState, Course, Enrolment, InstructorProfile, Lesson, LessonProgress, PhdStage, Subscription, User } from "./types";

export const publishedCourses = (courses: Course[]) => courses.filter((c) => c.status === "published");

export const allLessons = (course: Course): Lesson[] => course.sections.flatMap((s) => s.lessons);
export const courseMinutes = (course: Course) => allLessons(course).reduce((sum, l) => sum + l.durationMin, 0);

export function formatDuration(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h ? `${h} h${m ? ` ${m} min` : ""}` : `${m} min`;
}

export const stageById = (stages: PhdStage[], id: number) => stages.find((s) => s.id === id);

export function isOnSale(course: { compareAtPaise?: number; pricePaise: number; saleEndsAt?: string }, now = new Date()): boolean {
  return !!course.compareAtPaise && course.compareAtPaise > course.pricePaise && (!course.saleEndsAt || new Date(course.saleEndsAt) > now);
}

export function originalPriceIfOnSale(course: Course): number | undefined {
  return isOnSale(course) ? course.compareAtPaise : undefined;
}

export function instructorsOf(course: Course, users: User[]): User[] {
  return course.instructorIds.map((id) => users.find((u) => u.id === id)).filter((u): u is User => !!u);
}

export function instructorProfile(profiles: InstructorProfile[], userId: string) {
  return profiles.find((p) => p.userId === userId);
}

/** An enrolment counts while it is active and not past its expiry date. */
export const isEnrolmentLive = (e: Enrolment, now = new Date()) => e.status === "active" && (!e.expiresAt || new Date(e.expiresAt) > now);

export const activeEnrolment = (enrolments: Enrolment[], userId: string | undefined, courseId: string) =>
  userId ? enrolments.find((e) => e.userId === userId && e.courseId === courseId && isEnrolmentLive(e)) : undefined;

/** Share of a course's lessons the user has completed, 0 to 100. */
export function courseProgressPct(progress: LessonProgress[], userId: string | undefined, course: Course): number {
  if (!userId) return 0;
  const lessons = allLessons(course);
  if (!lessons.length) return 0;
  const done = progress.filter((p) => p.userId === userId && p.courseId === course.id && p.status === "completed").length;
  return Math.round((Math.min(done, lessons.length) / lessons.length) * 100);
}

/** The first lesson the user hasn't completed (or the first lesson if none are done). */
export function nextLesson(progress: LessonProgress[], userId: string | undefined, course: Course): Lesson | undefined {
  const lessons = allLessons(course);
  const done = new Set(progress.filter((p) => p.userId === userId && p.courseId === course.id && p.status === "completed").map((p) => p.lessonId));
  return lessons.find((l) => !done.has(l.id)) ?? lessons[0];
}

export const courseBySlug = (s: AppState, slug: string) => s.courses.find((c) => c.slug === slug);
export const bundleBySlug = (s: AppState, slug: string) => s.bundles.find((b) => b.slug === slug);

export const LEVEL_LABEL = { beginner: "Beginner", intermediate: "Intermediate", advanced: "Advanced" } as const;
export const TYPE_LABEL = { self_paced: "Self-paced", cohort: "Cohort", workshop: "Workshop", hybrid: "Hybrid" } as const;
export const SESSION_TYPE_LABEL = {
  live_class: "Live class", workshop: "Workshop", webinar: "Webinar", office_hours: "Office hours",
  clinic: "Clinic", guest_talk: "Guest talk", writing: "Writing session",
} as const;

/** Sample rating spread (5 to 1 stars, as shares of 100) that averages to the course rating. */
export function ratingDistribution(rating: number): number[] {
  const five = Math.round(Math.min(90, Math.max(30, (rating - 3.4) * 60)));
  const four = Math.round((100 - five) * 0.65);
  const three = Math.round((100 - five - four) * 0.6);
  const two = Math.round((100 - five - four - three) * 0.6);
  return [five, four, three, two, Math.max(0, 100 - five - four - three - two)];
}

export function bundleValue(courses: Course[], courseIds: string[]): number {
  return courses.filter((c) => courseIds.includes(c.id)).reduce((sum, c) => sum + c.pricePaise, 0);
}

/** The user's membership, if it still gives access: active, or past due inside the 3-day grace period. */
export function membershipOf(subscriptions: Subscription[], userId: string | undefined, now = new Date()): Subscription | undefined {
  if (!userId) return undefined;
  return subscriptions.find((s) => {
    if (s.userId !== userId || s.status === "expired") return false;
    const end = new Date(s.currentPeriodEnd).getTime();
    return s.status === "active" ? end > now.getTime() : end + GRACE_DAYS * 86400e3 > now.getTime();
  });
}
export const GRACE_DAYS = 3;

export interface CartLine {
  key: string;
  type: "course" | "bundle" | "session";
  id: string;
  title: string;
  subtitle: string;
  unitPaise: number;
  href: string;
  hue?: number;
}

/** Cart items resolved to titles, prices and links. Items that no longer exist are dropped. */
export function cartLines(state: AppState, items: { type: "course" | "bundle" | "session"; id: string }[]): CartLine[] {
  const lines: CartLine[] = [];
  for (const item of items) {
    if (item.type === "course") {
      const c = state.courses.find((x) => x.id === item.id);
      if (c && c.status !== "archived") lines.push({ key: `course:${c.id}`, type: "course", id: c.id, title: c.title, subtitle: "Course", unitPaise: c.pricePaise, href: `/courses/${c.slug}`, hue: c.hue });
    } else if (item.type === "bundle") {
      const b = state.bundles.find((x) => x.id === item.id);
      if (b) lines.push({ key: `bundle:${b.id}`, type: "bundle", id: b.id, title: b.title, subtitle: b.isLearningPath ? "Learning path" : "Bundle", unitPaise: b.pricePaise, href: `/bundles/${b.slug}`, hue: b.hue });
    } else {
      const s = state.sessions.find((x) => x.id === item.id);
      if (s) lines.push({ key: `session:${s.id}`, type: "session", id: s.id, title: s.title, subtitle: "Live session ticket", unitPaise: s.pricePaise ?? 0, href: `/live/${s.slug}` });
    }
  }
  return lines;
}
