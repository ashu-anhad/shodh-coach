import { and, eq, gt, inArray, isNull, or } from "drizzle-orm";

import { AppError } from "~/lib/errors";
import { STREAM_WINDOW_MIN } from "~/lib/support";
import { scrambleId } from "~/lib/youtube";
import { recordAudit } from "./audit";
import { invalidatePublic } from "./catalogue/cache";
import type { Db } from "./db/client";
import * as t from "./db/schema";
import { openLesson } from "./learning/service";
import { dbFileStore } from "./providers/files";
import { editable } from "./studio/courses";
import { downloadStored } from "./uploads";

/*
 * Videos are on YouTube (decision 2026-12-12; Mux was removed): lessons, live streams and their recordings are Unlisted
 * videos on the founder's channel, and ShodhCoach keeps only the video id. A viewer gets the id, scrambled, from these
 * functions after the access check; it is never in the public catalogue or a learner's data. Lesson files (PDF and other
 * downloads) are stored in PostgreSQL and also live here.
 */

export interface Viewer { id: string; permissions: Set<string> }

// ---- Playback ----

/**
 * A lesson's YouTube video: anyone may watch a preview lesson of a published course; otherwise the viewer needs a live
 * enrolment and the lesson must be open (drip and sequential locks, checked on the server). Course editors can always watch
 * their own lessons. The id is returned scrambled (`src/lib/youtube.ts`); it is never in the catalogue or a learner's data.
 */
export async function lessonPlayback(db: Db, viewer: Viewer | null, lessonId: string, now = new Date()) {
  const [l] = await db.select({ courseId: t.lessons.courseId, isPreview: t.lessons.isPreview, type: t.lessons.type, youtubeId: t.lessons.youtubeId, durationMin: t.lessons.durationMin, status: t.courses.status }).from(t.lessons).innerJoin(t.courses, eq(t.courses.id, t.lessons.courseId)).where(eq(t.lessons.id, lessonId)).limit(1);
  if (!l) throw new AppError("not_found", "Lesson not found.", 404);
  const preview = l.isPreview && (l.status === "published" || l.status === "unlisted");
  if (!preview) {
    if (!viewer) throw new AppError("unauthenticated", "Log in to watch this lesson.", 401);
    const editor = await editable(db, viewer, l.courseId).then(() => true, () => false);
    if (!editor) await openLesson(db, viewer.id, lessonId, now);
  }
  if (l.type !== "video" || !l.youtubeId) throw new AppError("no_video", "This lesson has no video yet.", 404);
  return { v: scrambleId(l.youtubeId), durationMin: l.durationMin };
}

/** Session managers and the session's hosts. */
const sessionStaff = (viewer: Viewer, s: typeof t.liveSessions.$inferSelect) => viewer.permissions.has("session.manage") || s.hostIds.includes(viewer.id);

/** The stream opens this long before the start (YouTube shows its own waiting screen until the host goes live). */
export const STREAM_OPENS_MIN = STREAM_WINDOW_MIN;

/**
 * The YouTube Live stream of a session, while it runs: for the hosts and session managers, and for people holding a seat
 * (the same people who get the join link). It opens 30 minutes before the start and closes when the host ends the session;
 * after that the same video is the recording. The id is returned scrambled.
 */
export async function streamPlayback(db: Db, viewer: Viewer, sessionId: string, now = new Date()) {
  const [s] = await db.select().from(t.liveSessions).where(eq(t.liveSessions.id, sessionId)).limit(1);
  if (!s || s.status === "cancelled") throw new AppError("not_found", "Session not found.", 404);
  if (!s.youtubeId) throw new AppError("no_video", "This session is not streamed on YouTube.", 404);
  if (s.status === "ended") throw new AppError("ended", "This session has ended. Watch the recording instead.", 409);
  if (!sessionStaff(viewer, s)) {
    const seated = (await db.select({ id: t.sessionRegistrations.id }).from(t.sessionRegistrations).where(and(eq(t.sessionRegistrations.sessionId, sessionId), eq(t.sessionRegistrations.userId, viewer.id), inArray(t.sessionRegistrations.status, ["registered", "attended"]))).limit(1)).length > 0;
    if (!seated) throw new AppError("forbidden", "Register for this session to watch it.", 403);
    if (now.getTime() < s.startsAt.getTime() - STREAM_OPENS_MIN * 60_000) throw new AppError("not_open", `The stream opens ${STREAM_OPENS_MIN} minutes before the start.`, 409);
  }
  return { v: scrambleId(s.youtubeId), startsAt: s.startsAt.toISOString() };
}

/**
 * A session recording (the YouTube video of the stream, once the session has ended): for anyone who registered (attended or
 * not), hosts and session managers; for any logged-in person when the session was open to everyone; for the course's
 * learners when it was a course session. Paid sessions: ticket holders only. The id is returned scrambled.
 */
export async function recordingPlayback(db: Db, viewer: Viewer, sessionId: string, now = new Date()) {
  const [s] = await db.select().from(t.liveSessions).where(eq(t.liveSessions.id, sessionId)).limit(1);
  if (!s || s.status === "cancelled") throw new AppError("not_found", "Session not found.", 404);
  const registered = (await db.select({ id: t.sessionRegistrations.id }).from(t.sessionRegistrations).where(and(eq(t.sessionRegistrations.sessionId, sessionId), eq(t.sessionRegistrations.userId, viewer.id), inArray(t.sessionRegistrations.status, ["registered", "attended", "absent"]))).limit(1)).length > 0;
  const learner = s.access === "course" && !!s.courseId && (await db.select({ id: t.enrolments.id }).from(t.enrolments).where(and(eq(t.enrolments.userId, viewer.id), eq(t.enrolments.courseId, s.courseId), eq(t.enrolments.status, "active"), or(isNull(t.enrolments.expiresAt), gt(t.enrolments.expiresAt, now)))).limit(1)).length > 0;
  const open = s.access === "public" || s.access === "registered";
  if (!sessionStaff(viewer, s) && !registered && !learner && !open) throw new AppError("forbidden", s.access === "paid" ? "The recording is for people who bought a ticket." : "The recording is for this course's learners.", 403);
  if (s.status !== "ended" || !s.recordingAvailable || !s.youtubeId) throw new AppError("no_video", "There is no recording yet.", 404);
  return { v: scrambleId(s.youtubeId) };
}

// ---- Lesson files (PDF and file lessons) ----

/** Uploads the PDF or file of a lesson (4 MB, stored in PostgreSQL like other files). The old file is replaced. */
export async function saveLessonFile(db: Db, viewer: Viewer, lessonId: string, file: { name: string; mime: string; data: Buffer }) {
  const [l] = await db.select({ courseId: t.lessons.courseId, type: t.lessons.type, fileId: t.lessons.fileId }).from(t.lessons).where(eq(t.lessons.id, lessonId)).limit(1);
  if (!l) throw new AppError("not_found", "Save the curriculum first, then add the file.", 404);
  if (l.type !== "pdf" && l.type !== "file") throw new AppError("not_file", "Only PDF and file lessons have a file.", 422);
  if (l.type === "pdf" && !/\.pdf$/i.test(file.name)) throw new AppError("bad_file_type", "Choose a PDF.", 422);
  await editable(db, viewer, l.courseId);
  await db.transaction(async (tx) => {
    const { id } = await dbFileStore(tx).put({ ...file, ownerId: viewer.id });
    await tx.update(t.lessons).set({ fileId: id, fileName: file.name.slice(0, 200) }).where(eq(t.lessons.id, lessonId));
    if (l.fileId) await tx.delete(t.files).where(eq(t.files.id, l.fileId));
    await recordAudit(tx, { actorId: viewer.id, action: "lesson.file_uploaded", entity: `Lesson ${lessonId}`, detail: file.name.slice(0, 200) });
  });
  invalidatePublic();
  return { fileName: file.name.slice(0, 200) };
}

export async function removeLessonFile(db: Db, viewer: Viewer, lessonId: string) {
  const [l] = await db.select({ courseId: t.lessons.courseId, fileId: t.lessons.fileId }).from(t.lessons).where(eq(t.lessons.id, lessonId)).limit(1);
  if (!l?.fileId) throw new AppError("not_found", "There is no file to remove.", 404);
  await editable(db, viewer, l.courseId);
  await db.transaction(async (tx) => {
    await tx.update(t.lessons).set({ fileId: null, fileName: null }).where(eq(t.lessons.id, lessonId));
    await tx.delete(t.files).where(eq(t.files.id, l.fileId!));
    await recordAudit(tx, { actorId: viewer.id, action: "lesson.file_removed", entity: `Lesson ${lessonId}`, detail: "" });
  });
  invalidatePublic();
}

/** Same access as the lesson itself: a preview lesson for anyone, otherwise an open lesson for an enrolled learner, or its editors. */
export async function lessonFile(db: Db, viewer: Viewer | null, lessonId: string, now = new Date()) {
  const [l] = await db.select({ courseId: t.lessons.courseId, isPreview: t.lessons.isPreview, fileId: t.lessons.fileId, status: t.courses.status }).from(t.lessons).innerJoin(t.courses, eq(t.courses.id, t.lessons.courseId)).where(eq(t.lessons.id, lessonId)).limit(1);
  if (!l) throw new AppError("not_found", "Lesson not found.", 404);
  if (!(l.isPreview && (l.status === "published" || l.status === "unlisted"))) {
    if (!viewer) throw new AppError("unauthenticated", "Log in to download this file.", 401);
    const editor = await editable(db, viewer, l.courseId).then(() => true, () => false);
    if (!editor) await openLesson(db, viewer.id, lessonId, now);
  }
  return downloadStored(db, l.fileId ?? undefined);
}
