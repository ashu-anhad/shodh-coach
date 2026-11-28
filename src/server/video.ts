import { randomUUID } from "node:crypto";

import { and, eq, gt, inArray, isNull, or } from "drizzle-orm";

import { AppError } from "~/lib/errors";
import { recordAudit } from "./audit";
import { invalidatePublic } from "./catalogue/cache";
import type { Db } from "./db/client";
import * as t from "./db/schema";
import { enqueue } from "./jobs/runner";
import { openLesson } from "./learning/service";
import { manageable } from "./live/sessions";
import { dbFileStore } from "./providers/files";
import type { VideoEvent, VideoProvider } from "./providers/types";
import { editable } from "./studio/courses";
import { downloadStored } from "./uploads";

/*
 * Lesson videos and live-session recordings on Mux (BRD: Mux for video). The browser uploads straight to Mux with a one-time
 * URL, so a video never passes through our functions (decision D3). Mux tells us when it is ready (signed webhook), or the
 * studio asks for the status. Playback ids are signed-only: a viewer gets a short-lived token after the access check.
 */

export type VideoOwner = { type: "lesson" | "session"; id: string };
export interface Viewer { id: string; permissions: Set<string> }
export interface VideoStatus { status: "none" | "waiting" | "processing" | "ready" | "errored"; fileName?: string; durationSec?: number; error?: string }

const toStatus = (v: typeof t.videos.$inferSelect | undefined): VideoStatus =>
  v ? { status: v.status as VideoStatus["status"], fileName: v.fileName ?? undefined, durationSec: v.durationSec ?? undefined, error: v.error ?? undefined } : { status: "none" };

/** Course editors for a lesson's video; the host or a session manager for a recording. */
async function mayManage(db: Db, viewer: Viewer, owner: VideoOwner) {
  if (owner.type === "lesson") {
    const [l] = await db.select({ courseId: t.lessons.courseId, type: t.lessons.type }).from(t.lessons).where(eq(t.lessons.id, owner.id)).limit(1);
    if (!l) throw new AppError("not_found", "Save the curriculum first, then add the video.", 404);
    if (l.type !== "video") throw new AppError("not_video", "Only video lessons have a video.", 422);
    await editable(db, viewer, l.courseId);
    return;
  }
  if (!viewer.permissions.has("session.manage") && !viewer.permissions.has("session.manage_own")) throw new AppError("forbidden", "You don't have permission to do this.", 403);
  await manageable(db, viewer, owner.id);
}

async function rowFor(db: Db, owner: VideoOwner) {
  const [v] = await db.select().from(t.videos).where(and(eq(t.videos.ownerType, owner.type), eq(t.videos.ownerId, owner.id))).limit(1);
  return v;
}

/**
 * A one-time upload URL for this lesson or recording. A new upload replaces the current video at once: the old one stops
 * playing and is deleted from Mux by a job.
 */
export async function startUpload(db: Db, video: VideoProvider, viewer: Viewer, owner: VideoOwner, fileName: string, appUrl: string, now = new Date()) {
  await mayManage(db, viewer, owner);
  const existing = await rowFor(db, owner);
  const id = existing?.id ?? randomUUID();
  const { uploadUrl, uploadId } = await video.createUpload({ passthrough: id, corsOrigin: appUrl });
  await db.transaction(async (tx) => {
    const values = { uploadId, assetId: null, playbackId: null, status: "waiting", durationSec: null, error: null, fileName: fileName.slice(0, 200), createdBy: viewer.id, updatedAt: now };
    await tx.insert(t.videos).values({ id, ownerType: owner.type, ownerId: owner.id, ...values, createdAt: now }).onConflictDoUpdate({ target: [t.videos.ownerType, t.videos.ownerId], set: values });
    if (existing?.assetId) await enqueue(tx, "video.delete", { assetId: existing.assetId }, now);
    await clearOwner(tx, owner);
    await recordAudit(tx, { actorId: viewer.id, action: "video.upload_started", entity: `${owner.type === "lesson" ? "Lesson" : "Session"} ${owner.id}`, detail: fileName.slice(0, 200) });
  });
  invalidatePublic();
  return { uploadUrl, status: { status: "waiting", fileName } as VideoStatus };
}

/** While a new video is processing there is nothing to play. */
async function clearOwner(tx: Db, owner: VideoOwner) {
  if (owner.type === "lesson") await tx.update(t.lessons).set({ muxAssetId: null }).where(eq(t.lessons.id, owner.id));
  else await tx.update(t.liveSessions).set({ recordingAvailable: false }).where(eq(t.liveSessions.id, owner.id));
}

/** The video is ready: the lesson takes its real length (progress and completion use it), the recording becomes available. */
async function markReady(tx: Db, v: typeof t.videos.$inferSelect, asset: { assetId: string; playbackId: string; durationSec?: number }, now: Date) {
  const durationSec = asset.durationSec ? Math.round(asset.durationSec) : null;
  await tx.update(t.videos).set({ status: "ready", assetId: asset.assetId, playbackId: asset.playbackId, durationSec, error: null, updatedAt: now }).where(eq(t.videos.id, v.id));
  if (v.ownerType === "lesson") await tx.update(t.lessons).set({ muxAssetId: asset.assetId, videoName: v.fileName, ...(durationSec ? { durationMin: Math.max(1, Math.round(durationSec / 60)) } : {}) }).where(eq(t.lessons.id, v.ownerId));
  else await tx.update(t.liveSessions).set({ recordingAvailable: true }).where(eq(t.liveSessions.id, v.ownerId));
}

/** Applies one Mux event. Events for an upload that has since been replaced match no row and are ignored. */
export async function applyVideoEvent(tx: Db, video: VideoProvider, ev: VideoEvent, now: Date): Promise<boolean> {
  if (ev.type === "ignored") return false;
  const match = ev.type === "upload.asset_created" ? eq(t.videos.uploadId, ev.uploadId)
    : or(ev.assetId ? eq(t.videos.assetId, ev.assetId) : undefined, ev.uploadId ? eq(t.videos.uploadId, ev.uploadId) : undefined);
  if (!match) return false;
  const [v] = await tx.select().from(t.videos).where(match).for("update").limit(1);
  if (!v) return false;
  if (ev.type === "upload.asset_created") {
    if (v.status === "waiting") await tx.update(t.videos).set({ assetId: ev.assetId, status: "processing", updatedAt: now }).where(eq(t.videos.id, v.id));
  } else if (ev.type === "asset.ready") {
    const playbackId = ev.playbackId ?? (await video.getAsset(ev.assetId))?.playbackId;
    if (!playbackId) throw new Error(`Mux asset ${ev.assetId} has no signed playback id`);
    await markReady(tx, v, { assetId: ev.assetId, playbackId, durationSec: ev.durationSec }, now);
  } else {
    await tx.update(t.videos).set({ status: "errored", error: (ev.message ?? "Mux could not process this file.").slice(0, 500), updatedAt: now }).where(eq(t.videos.id, v.id));
  }
  return true;
}

/** The signed webhook: verified on the raw body, stored once by Mux's event id (a repeat is ignored), applied in the same transaction. */
export async function handleMuxWebhook(db: Db, video: VideoProvider, rawBody: string, signature: string, now = new Date()) {
  if (!video.verifyWebhook(rawBody, signature, now)) throw new AppError("bad_signature", "Invalid signature.", 400);
  const ev = video.parseWebhook(rawBody);
  let changed = false;
  await db.transaction(async (tx) => {
    const fresh = await tx.insert(t.webhookEvents).values({ id: `mux:${ev.id}`, provider: "mux", type: ev.type, payload: JSON.parse(rawBody), processedAt: now }).onConflictDoNothing().returning({ id: t.webhookEvents.id });
    if (fresh.length) changed = await applyVideoEvent(tx, video, ev, now);
  });
  if (changed) invalidatePublic();
}

/** The studio's status check. If no webhook arrived (not set up, or delayed), it asks Mux directly. */
export async function videoStatus(db: Db, video: VideoProvider, viewer: Viewer, owner: VideoOwner, now = new Date()): Promise<VideoStatus> {
  await mayManage(db, viewer, owner);
  let v = await rowFor(db, owner);
  if (v && (v.status === "waiting" || v.status === "processing")) {
    const assetId = v.assetId ?? (v.uploadId ? (await video.getUpload(v.uploadId))?.assetId : undefined);
    const asset = assetId ? await video.getAsset(assetId) : null;
    await db.transaction(async (tx) => {
      if (assetId && !v!.assetId) await applyVideoEvent(tx, video, { id: "poll", type: "upload.asset_created", uploadId: v!.uploadId!, assetId }, now);
      if (asset?.status === "ready" && asset.playbackId) await applyVideoEvent(tx, video, { id: "poll", type: "asset.ready", assetId: assetId!, uploadId: v!.uploadId ?? undefined, playbackId: asset.playbackId, durationSec: asset.durationSec }, now);
      if (asset?.status === "errored") await applyVideoEvent(tx, video, { id: "poll", type: "asset.errored", assetId: assetId!, uploadId: v!.uploadId ?? undefined }, now);
    });
    if (asset?.status === "ready") invalidatePublic();
    v = await rowFor(db, owner);
  }
  return toStatus(v);
}

/** Removes the video (the lesson then has none; the recording is no longer available). */
export async function removeVideo(db: Db, viewer: Viewer, owner: VideoOwner, now = new Date()) {
  await mayManage(db, viewer, owner);
  await db.transaction(async (tx) => {
    const [v] = await tx.delete(t.videos).where(and(eq(t.videos.ownerType, owner.type), eq(t.videos.ownerId, owner.id))).returning();
    if (!v) throw new AppError("not_found", "There is no video to remove.", 404);
    if (v.assetId) await enqueue(tx, "video.delete", { assetId: v.assetId }, now);
    await clearOwner(tx, owner);
    if (owner.type === "lesson") await tx.update(t.lessons).set({ videoName: null }).where(eq(t.lessons.id, owner.id));
    await recordAudit(tx, { actorId: viewer.id, action: "video.removed", entity: `${owner.type === "lesson" ? "Lesson" : "Session"} ${owner.id}`, detail: v.fileName ?? "" });
  });
  invalidatePublic();
}

// ---- Playback ----

const PLAYBACK_TTL = 6 * 3600;

async function readyVideo(db: Db, owner: VideoOwner) {
  const v = await rowFor(db, owner);
  if (!v || v.status !== "ready" || !v.playbackId) throw new AppError("no_video", "This video is not ready yet.", 404);
  return v;
}

/**
 * A lesson video: anyone may watch a preview lesson of a published course; otherwise the viewer needs a live enrolment and the
 * lesson must be open (drip and sequential locks, checked on the server). Course editors can always watch their own lessons.
 */
export async function lessonPlayback(db: Db, video: VideoProvider, viewer: Viewer | null, lessonId: string, now = new Date()) {
  const [l] = await db.select({ courseId: t.lessons.courseId, isPreview: t.lessons.isPreview, status: t.courses.status }).from(t.lessons).innerJoin(t.courses, eq(t.courses.id, t.lessons.courseId)).where(eq(t.lessons.id, lessonId)).limit(1);
  if (!l) throw new AppError("not_found", "Lesson not found.", 404);
  const preview = l.isPreview && (l.status === "published" || l.status === "unlisted");
  if (!preview) {
    if (!viewer) throw new AppError("unauthenticated", "Log in to watch this lesson.", 401);
    const editor = await editable(db, viewer, l.courseId).then(() => true, () => false);
    if (!editor) await openLesson(db, viewer.id, lessonId, now);
  }
  const v = await readyVideo(db, { type: "lesson", id: lessonId });
  return { playbackId: v.playbackId!, token: await video.playbackToken(v.playbackId!, PLAYBACK_TTL), durationSec: v.durationSec ?? undefined, expiresAt: new Date(now.getTime() + PLAYBACK_TTL * 1000).toISOString() };
}

/**
 * A session recording: for anyone who registered (attended or not), hosts and session managers; for any logged-in person when
 * the session was open to everyone; for the course's learners when it was a course session. Paid sessions: ticket holders only.
 */
export async function recordingPlayback(db: Db, video: VideoProvider, viewer: Viewer, sessionId: string, now = new Date()) {
  const [s] = await db.select().from(t.liveSessions).where(eq(t.liveSessions.id, sessionId)).limit(1);
  if (!s || s.status === "cancelled") throw new AppError("not_found", "Session not found.", 404);
  const staff = viewer.permissions.has("session.manage") || s.hostIds.includes(viewer.id);
  const registered = (await db.select({ id: t.sessionRegistrations.id }).from(t.sessionRegistrations).where(and(eq(t.sessionRegistrations.sessionId, sessionId), eq(t.sessionRegistrations.userId, viewer.id), inArray(t.sessionRegistrations.status, ["registered", "attended", "absent"]))).limit(1)).length > 0;
  const learner = s.access === "course" && !!s.courseId && (await db.select({ id: t.enrolments.id }).from(t.enrolments).where(and(eq(t.enrolments.userId, viewer.id), eq(t.enrolments.courseId, s.courseId), eq(t.enrolments.status, "active"), or(isNull(t.enrolments.expiresAt), gt(t.enrolments.expiresAt, now)))).limit(1)).length > 0;
  const open = s.access === "public" || s.access === "registered";
  if (!staff && !registered && !learner && !open) throw new AppError("forbidden", s.access === "paid" ? "The recording is for people who bought a ticket." : "The recording is for this course's learners.", 403);
  const v = await readyVideo(db, { type: "session", id: sessionId });
  return { playbackId: v.playbackId!, token: await video.playbackToken(v.playbackId!, PLAYBACK_TTL), durationSec: v.durationSec ?? undefined, expiresAt: new Date(now.getTime() + PLAYBACK_TTL * 1000).toISOString() };
}

/** For the studio: the video state of every lesson in these courses, and of these sessions. */
export async function videoStates(db: Db, owners: VideoOwner[]) {
  const ids = owners.map((o) => o.id);
  if (!ids.length) return {};
  const rows = await db.select().from(t.videos).where(inArray(t.videos.ownerId, ids));
  return Object.fromEntries(rows.filter((r) => owners.some((o) => o.type === r.ownerType && o.id === r.ownerId)).map((r) => [`${r.ownerType}:${r.ownerId}`, toStatus(r)]));
}

/**
 * Development only (mock video): takes the uploaded file and pretends Mux processed it, through the same signed webhook path
 * the real service uses.
 */
export async function devCompleteUpload(db: Db, video: VideoProvider & { sign?: (raw: string, at: Date) => string; uploads?: Map<string, { passthrough: string; assetId?: string }> }, uploadId: string, now = new Date()) {
  const upload = video.uploads?.get(uploadId);
  if (!upload || !video.sign) throw new AppError("not_found", "Upload not found.", 404);
  upload.assetId = `asset-${uploadId.slice(-12)}`;
  const [v] = await db.select().from(t.videos).where(eq(t.videos.uploadId, uploadId)).limit(1);
  const created = JSON.stringify({ id: `${uploadId}-created`, type: "video.upload.asset_created", data: { id: uploadId, asset_id: upload.assetId } });
  const ready = JSON.stringify({ id: `${uploadId}-ready`, type: "video.asset.ready", data: { id: upload.assetId, upload_id: uploadId, passthrough: upload.passthrough, duration: v?.ownerType === "lesson" ? 300 : 3600, playback_ids: [{ id: `mock-${upload.assetId}`, policy: "signed" }] } });
  await handleMuxWebhook(db, video, created, video.sign(created, now), now);
  await handleMuxWebhook(db, video, ready, video.sign(ready, now), now);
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
