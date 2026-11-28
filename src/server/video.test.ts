import { createVerify, generateKeyPairSync } from "node:crypto";

import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createSeedState } from "~/data/seed";
import { setDatabase, type Db } from "./db/client";
import * as t from "./db/schema";
import { createTestDb } from "./db/testing";
import { MockVideo } from "./providers/mock";
import { MuxVideo, parseMuxEvent } from "./providers/mux";
import { seedDatabase } from "./seed";
import { saveCurriculum } from "./studio/courses";
import * as video from "./video";

let db: Db;
let close: () => Promise<void>;
const state = createSeedState();
const perms = (role: keyof typeof state.rolePermissions) => new Set(state.rolePermissions[role]);
const ANANYA = { id: "u-ananya", permissions: perms("instructor") }; // teaches c00 and c01, hosts s01
const MEENA = { id: "u-meena", permissions: perms("instructor") };
const PRIYA = { id: "u-priya", permissions: new Set<string>() }; // enrolled in c01
const STRANGER = { id: "u-rajesh-x", permissions: new Set<string>() };
const event = (type: string, data: Record<string, unknown>, id = `evt-${Math.random().toString(36).slice(2)}`) => JSON.stringify({ id, type, data });

beforeAll(async () => {
  ({ db, close } = await createTestDb());
  await seedDatabase(db, state);
  setDatabase(db);
  await db.insert(t.users).values({ id: STRANGER.id, email: "stranger@example.in", fullName: "Not Enrolled", emailVerified: true, onboarded: true, policiesAccepted: true });
}, 120000);
afterAll(async () => { setDatabase(undefined); await close(); });

describe("Mux provider (REST, signed playback)", () => {
  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048, privateKeyEncoding: { type: "pkcs1", format: "pem" }, publicKeyEncoding: { type: "spki", format: "pem" } });
  const calls: { url: string; init: RequestInit }[] = [];
  const mux = new MuxVideo({
    tokenId: "tid", tokenSecret: "tsecret", signingKeyId: "key-1", signingKeyPrivate: Buffer.from(privateKey).toString("base64"), webhookSecret: "whsec",
    fetch: (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return new Response(JSON.stringify({ data: { id: "up-1", url: "https://storage.googleapis.com/upload/up-1" } }), { status: 201 });
    }) as unknown as typeof fetch,
  });

  it("creates direct uploads with a signed playback policy only, authenticated with the access token", async () => {
    const r = await mux.createUpload({ passthrough: "video-row-1", corsOrigin: "https://app.example" });
    expect(r).toEqual({ uploadId: "up-1", uploadUrl: "https://storage.googleapis.com/upload/up-1" });
    expect(calls[0].url).toBe("https://api.mux.com/video/v1/uploads");
    expect(JSON.parse(String(calls[0].init.body))).toMatchObject({ cors_origin: "https://app.example", new_asset_settings: { playback_policies: ["signed"], passthrough: "video-row-1" } });
    expect((calls[0].init.headers as Record<string, string>).authorization).toBe(`Basic ${Buffer.from("tid:tsecret").toString("base64")}`);
  });

  it("signs playback tokens (RS256, kid, aud v, expiry) that verify with the public key", async () => {
    const jwt = await mux.playbackToken("play-1", 600);
    const [h, p, sig] = jwt.split(".");
    expect(JSON.parse(Buffer.from(h, "base64url").toString())).toEqual({ alg: "RS256", typ: "JWT", kid: "key-1" });
    const claims = JSON.parse(Buffer.from(p, "base64url").toString());
    expect(claims).toMatchObject({ sub: "play-1", aud: "v" });
    expect(claims.exp - Date.now() / 1000).toBeGreaterThan(590);
    expect(createVerify("RSA-SHA256").update(`${h}.${p}`).verify(publicKey, Buffer.from(sig, "base64url"))).toBe(true);
  });

  it("accepts only webhooks signed with the secret over the raw body, within 5 minutes", () => {
    const body = event("video.asset.ready", { id: "as-1" });
    const now = new Date();
    const sign = (raw: string, at: Date, secret = "whsec") => new MockVideo(secret).sign(raw, at);
    expect(mux.verifyWebhook(body, sign(body, now), now)).toBe(true);
    expect(mux.verifyWebhook(body.replace("as-1", "as-2"), sign(body, now), now)).toBe(false);
    expect(mux.verifyWebhook(body, sign(body, now, "other"), now)).toBe(false);
    expect(mux.verifyWebhook(body, sign(body, new Date(now.getTime() - 6 * 60e3)), now)).toBe(false);
    expect(mux.verifyWebhook(body, "", now)).toBe(false);
  });

  it("reads the events the app acts on", () => {
    expect(parseMuxEvent(event("video.upload.asset_created", { id: "up-1", asset_id: "as-1" }, "e1"))).toEqual({ id: "e1", type: "upload.asset_created", uploadId: "up-1", assetId: "as-1" });
    expect(parseMuxEvent(event("video.asset.ready", { id: "as-1", upload_id: "up-1", duration: 312.4, passthrough: "v1", playback_ids: [{ id: "pub", policy: "public" }, { id: "sig", policy: "signed" }] }, "e2"))).toMatchObject({ type: "asset.ready", playbackId: "sig", durationSec: 312.4 });
    expect(parseMuxEvent(event("video.upload.cancelled", { id: "up-1" })).type).toBe("upload.errored");
    expect(parseMuxEvent(event("video.asset.created", { id: "as-1" })).type).toBe("ignored");
  });
});

describe("lesson videos: upload, webhook, playback (BRD: Mux, signed playback)", () => {
  const mock = new MockVideo();
  const lesson = { type: "lesson" as const, id: "c01-s1-l2" };
  const hook = (raw: string, at = new Date()) => video.handleMuxWebhook(db, mock, raw, mock.sign(raw, at), at);
  let uploadId = "";

  it("only the course's instructors (and managers) can upload; learners and other instructors cannot", async () => {
    await expect(video.startUpload(db, mock, MEENA, lesson, "intro.mp4", "https://app.test")).rejects.toMatchObject({ status: 403 });
    await expect(video.startUpload(db, mock, PRIYA, lesson, "intro.mp4", "https://app.test")).rejects.toMatchObject({ status: 403 });
    await expect(video.startUpload(db, mock, ANANYA, { type: "lesson", id: "c01-s1-l3" }, "quiz.mp4", "https://app.test")).rejects.toMatchObject({ code: "not_video" });
    const r = await video.startUpload(db, mock, ANANYA, lesson, "intro.mp4", "https://app.test");
    expect(r.uploadUrl).toMatch(/^https:\/\/app\.test\/api\/dev\/video-upload\/mock-upload-/);
    const [row] = await db.select().from(t.videos).where(eq(t.videos.ownerId, lesson.id));
    expect(row).toMatchObject({ status: "waiting", fileName: "intro.mp4", ownerType: "lesson" });
    uploadId = row.uploadId!;
  });

  it("nothing plays until Mux says the video is ready; then enrolled learners get a short-lived token", async () => {
    await expect(video.lessonPlayback(db, mock, PRIYA, lesson.id)).rejects.toMatchObject({ code: "no_video" });
    await hook(event("video.upload.asset_created", { id: uploadId, asset_id: "as-1" }));
    expect((await db.select().from(t.videos).where(eq(t.videos.ownerId, lesson.id)))[0]).toMatchObject({ status: "processing", assetId: "as-1" });
    const ready = event("video.asset.ready", { id: "as-1", upload_id: uploadId, duration: 431, playback_ids: [{ id: "pb-1", policy: "signed" }] }, "ready-1");
    await hook(ready);
    await hook(ready); // a repeated delivery is ignored
    expect((await db.select().from(t.webhookEvents).where(eq(t.webhookEvents.id, "mux:ready-1")))).toHaveLength(1);
    expect((await db.select().from(t.lessons).where(eq(t.lessons.id, lesson.id)))[0]).toMatchObject({ muxAssetId: "as-1", durationMin: 7, videoName: "intro.mp4" });
    const play = await video.lessonPlayback(db, mock, PRIYA, lesson.id);
    expect(play).toMatchObject({ playbackId: "pb-1", durationSec: 431 });
    expect(JSON.parse(Buffer.from(play.token, "base64url").toString())).toMatchObject({ sub: "pb-1", aud: "v" });
    expect((await video.lessonPlayback(db, mock, ANANYA, lesson.id)).playbackId).toBe("pb-1"); // the instructor previews their lesson
  });

  it("refuses visitors and people without access; forged webhooks change nothing", async () => {
    await expect(video.lessonPlayback(db, mock, null, lesson.id)).rejects.toMatchObject({ status: 401 });
    await expect(video.lessonPlayback(db, mock, STRANGER, lesson.id)).rejects.toMatchObject({ status: 403 });
    const forged = event("video.asset.errored", { id: "as-1" });
    await expect(video.handleMuxWebhook(db, mock, forged, "t=1,v1=00", new Date())).rejects.toMatchObject({ code: "bad_signature" });
    expect((await db.select().from(t.videos).where(eq(t.videos.ownerId, lesson.id)))[0].status).toBe("ready");
  });

  it("a preview lesson plays for visitors", async () => {
    const preview = { type: "lesson" as const, id: "c01-s1-l1" };
    await video.startUpload(db, mock, ANANYA, preview, "welcome.mp4", "https://app.test");
    const [row] = await db.select().from(t.videos).where(eq(t.videos.ownerId, preview.id));
    await hook(event("video.asset.ready", { id: "as-p", upload_id: row.uploadId, duration: 60, playback_ids: [{ id: "pb-p", policy: "signed" }] }));
    expect((await video.lessonPlayback(db, mock, null, preview.id)).playbackId).toBe("pb-p");
  });

  it("replacing a video stops the old one at once and deletes it from Mux by a job; late events for the old upload are ignored", async () => {
    await video.startUpload(db, mock, ANANYA, lesson, "intro-v2.mp4", "https://app.test");
    const jobs = await db.select().from(t.jobs).where(eq(t.jobs.kind, "video.delete"));
    expect(jobs.map((j) => j.payload)).toContainEqual({ assetId: "as-1" });
    await expect(video.lessonPlayback(db, mock, PRIYA, lesson.id)).rejects.toMatchObject({ code: "no_video" });
    await hook(event("video.asset.ready", { id: "as-1", upload_id: uploadId, duration: 431, playback_ids: [{ id: "pb-1", policy: "signed" }] }));
    expect((await db.select().from(t.videos).where(eq(t.videos.ownerId, lesson.id)))[0].status).toBe("waiting");
  });

  it("the studio's status check asks Mux when no webhook came", async () => {
    const [row] = await db.select().from(t.videos).where(eq(t.videos.ownerId, lesson.id));
    mock.uploads.get(row.uploadId!)!.assetId = "as-2";
    expect(await video.videoStatus(db, mock, ANANYA, lesson)).toMatchObject({ status: "ready", fileName: "intro-v2.mp4", durationSec: 60 });
    expect((await video.lessonPlayback(db, mock, PRIYA, lesson.id)).playbackId).toBe("mock-as-2");
  });

  it("removing the lesson from the curriculum removes its video", async () => {
    const course = state.courses.find((c) => c.id === "c01")!;
    const sections = course.sections.map((s) => ({ ...s, lessons: s.lessons.filter((l) => l.id !== lesson.id) }));
    await saveCurriculum(db, ANANYA, "c01", sections);
    expect(await db.select().from(t.videos).where(eq(t.videos.ownerId, lesson.id))).toHaveLength(0);
    expect((await db.select().from(t.jobs).where(eq(t.jobs.kind, "video.delete"))).map((j) => j.payload)).toContainEqual({ assetId: "as-2" });
  });

  it("a curriculum save keeps the real video length and name", async () => {
    const course = state.courses.find((c) => c.id === "c01")!;
    await saveCurriculum(db, ANANYA, "c01", course.sections.map((s) => ({ ...s, lessons: s.lessons.filter((l) => l.id !== lesson.id).map((l) => (l.id === "c01-s1-l1" ? { ...l, durationMin: 99, videoName: "browser.mp4" } : l)) })));
    expect((await db.select().from(t.lessons).where(eq(t.lessons.id, "c01-s1-l1")))[0]).toMatchObject({ durationMin: 1, videoName: "welcome.mp4" });
  });
});

describe("session recordings", () => {
  const mock = new MockVideo();

  it("hosts upload; when ready the recording is available to the right people only", async () => {
    await expect(video.startUpload(db, mock, { id: "u-vikram", permissions: perms("instructor") }, { type: "session", id: "s01" }, "rec.mp4", "https://app.test")).rejects.toMatchObject({ status: 403 });
    await video.startUpload(db, mock, ANANYA, { type: "session", id: "s01" }, "rec.mp4", "https://app.test");
    const [row] = await db.select().from(t.videos).where(and(eq(t.videos.ownerType, "session"), eq(t.videos.ownerId, "s01")));
    const raw = event("video.asset.ready", { id: "as-r", upload_id: row.uploadId, duration: 3600, playback_ids: [{ id: "pb-r", policy: "signed" }] });
    await video.handleMuxWebhook(db, mock, raw, mock.sign(raw, new Date()));
    expect((await db.select().from(t.liveSessions).where(eq(t.liveSessions.id, "s01")))[0].recordingAvailable).toBe(true);
    expect((await video.recordingPlayback(db, mock, STRANGER, "s01")).playbackId).toBe("pb-r"); // a public session: anyone logged in

    await video.startUpload(db, mock, { id: "u-vikram", permissions: perms("instructor") }, { type: "session", id: "s04" }, "paid.mp4", "https://app.test");
    const [paid] = await db.select().from(t.videos).where(and(eq(t.videos.ownerType, "session"), eq(t.videos.ownerId, "s04")));
    await video.devCompleteUpload(db, mock, paid.uploadId!);
    await expect(video.recordingPlayback(db, mock, STRANGER, "s04")).rejects.toMatchObject({ status: 403 });
    expect((await video.recordingPlayback(db, mock, { id: "u-vikram", permissions: perms("instructor") }, "s04")).playbackId).toMatch(/^mock-/);
  });
});

describe("lesson files (PDF and file lessons)", () => {
  const pdf = (name = "notes.pdf", size = 2000) => ({ name, mime: "application/pdf", data: Buffer.alloc(size, 7) });

  it("course editors upload a PDF; learners with access download it; others are refused", async () => {
    await db.insert(t.lessons).values({ id: "c01-s1-pdf", sectionId: "c01-s1", courseId: "c01", title: "Reading list", type: "pdf", position: 9 });
    await expect(video.saveLessonFile(db, ANANYA, "c01-s1-l1", pdf())).rejects.toMatchObject({ code: "not_file" });
    await expect(video.saveLessonFile(db, ANANYA, "c01-s1-pdf", pdf("notes.docx"))).rejects.toMatchObject({ code: "bad_file_type" });
    await expect(video.saveLessonFile(db, MEENA, "c01-s1-pdf", pdf())).rejects.toMatchObject({ status: 403 });
    expect(await video.saveLessonFile(db, ANANYA, "c01-s1-pdf", pdf())).toEqual({ fileName: "notes.pdf" });
    const res = await video.lessonFile(db, PRIYA, "c01-s1-pdf");
    expect(res.headers.get("content-disposition")).toContain("notes.pdf");
    expect((await res.arrayBuffer()).byteLength).toBe(2000);
    await expect(video.lessonFile(db, STRANGER, "c01-s1-pdf")).rejects.toMatchObject({ status: 403 });
    await expect(video.lessonFile(db, null, "c01-s1-pdf")).rejects.toMatchObject({ status: 401 });
  });

  it("a new file replaces the old one, and removing the lesson removes its file", async () => {
    const [before] = await db.select().from(t.lessons).where(eq(t.lessons.id, "c01-s1-pdf"));
    await video.saveLessonFile(db, ANANYA, "c01-s1-pdf", pdf("notes-v2.pdf", 10));
    expect(await db.select().from(t.files).where(eq(t.files.id, before.fileId!))).toHaveLength(0);
    const [after] = await db.select().from(t.lessons).where(eq(t.lessons.id, "c01-s1-pdf"));
    expect(after.fileName).toBe("notes-v2.pdf");
    const lessons = await db.select().from(t.lessons).where(eq(t.lessons.courseId, "c01"));
    const course = state.courses.find((c) => c.id === "c01")!;
    await saveCurriculum(db, ANANYA, "c01", course.sections.map((s) => ({ ...s, lessons: s.lessons.filter((l) => lessons.some((x) => x.id === l.id)) })));
    expect(await db.select().from(t.files).where(eq(t.files.id, after.fileId!))).toHaveLength(0);
  });
});
