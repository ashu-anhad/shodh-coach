import type { Course, Enrolment, Lesson } from "./types";

export type LessonLock = { locked: false } | { locked: true; reason: "drip"; unlocksAt: string } | { locked: true; reason: "previous"; blockedBy: Lesson };

/**
 * Whether a lesson can be opened (FR-CRS-14, 15). Drip lessons open a number of days after enrolment;
 * in a sequential course each lesson needs the one before it completed.
 */
export function lessonLock(course: Course, lesson: Lesson, enrolment: Pick<Enrolment, "startsAt">, completed: Set<string>, now: number): LessonLock {
  if (lesson.dripDays) {
    const unlocksAt = new Date(new Date(enrolment.startsAt).getTime() + lesson.dripDays * 86400e3);
    if (unlocksAt.getTime() > now) return { locked: true, reason: "drip", unlocksAt: unlocksAt.toISOString() };
  }
  if (course.sequential) {
    const lessons = course.sections.flatMap((s) => s.lessons);
    const previous = lessons[lessons.findIndex((l) => l.id === lesson.id) - 1];
    if (previous && !completed.has(previous.id)) return { locked: true, reason: "previous", blockedBy: previous };
  }
  return { locked: false };
}

/** Certificate numbers skip look-alike characters (0/O, 1/I) so they are easy to read out. */
const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export function newCertificateNo(random: () => number = Math.random): string {
  let id = "";
  for (let i = 0; i < 8; i++) id += ALPHABET[Math.floor(random() * ALPHABET.length)];
  return `OA-C-${id}`;
}

export const VIDEO_COMPLETE_AT = 0.9;
