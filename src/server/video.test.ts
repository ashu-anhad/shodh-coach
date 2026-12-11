import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createSeedState } from "~/data/seed";
import { setDatabase, type Db } from "./db/client";
import * as t from "./db/schema";
import { createTestDb } from "./db/testing";
import { seedDatabase } from "./seed";
import { invalidatePublic, getPublicSnapshot } from "./catalogue/cache";
import { myLearning } from "./learning/service";
import { endSession, mySessions, saveSession, studioSessions, type SessionInput } from "./live/sessions";
import { listStudioCourses, saveCurriculum } from "./studio/courses";
import { unscrambleId } from "~/lib/youtube";
import * as video from "./video";

let db: Db;
let close: () => Promise<void>;
const state = createSeedState();
const perms = (role: keyof typeof state.rolePermissions) => new Set(state.rolePermissions[role]);
const ANANYA = { id: "u-ananya", permissions: perms("instructor") }; // teaches c00 and c01, hosts s01
const MEENA = { id: "u-meena", permissions: perms("instructor") };
const PRIYA = { id: "u-priya", permissions: new Set<string>() }; // enrolled in c01
const STRANGER = { id: "u-rajesh-x", permissions: new Set<string>() };
/** The current details of a sample session, as the edit form would send them back. */
const inputOf = (id: string): SessionInput => {
  const x = state.sessions.find((s) => s.id === id)!;
  return { title: x.title, description: x.description, type: x.type, startsAt: x.startsAt, durationMin: x.durationMin, capacity: x.capacity, access: x.access, courseId: x.courseId, stageId: x.stageId, pricePaise: x.pricePaise };
};

beforeAll(async () => {
  ({ db, close } = await createTestDb());
  await seedDatabase(db, state);
  setDatabase(db);
  await db.insert(t.users).values({ id: STRANGER.id, email: "stranger@example.in", fullName: "Not Enrolled", emailVerified: true, onboarded: true, policiesAccepted: true });
}, 120000);
afterAll(async () => { setDatabase(undefined); await close(); });

describe("lesson videos on YouTube: saved by editors, handed out only after the access check", () => {
  const YT = "aBc_123-xYz";
  const PREVIEW_YT = "PrEvIeW-0_1";
  const course = () => state.courses.find((c) => c.id === "c01")!;
  const withVideos = (ids: Record<string, string | undefined>) => course().sections.map((s) => ({ ...s, lessons: s.lessons.map((l) => (l.id in ids ? { ...l, youtubeId: ids[l.id] } : l)) }));

  it("course editors save a YouTube id on a video lesson; a bad id is refused; other lesson types keep none", async () => {
    await expect(saveCurriculum(db, ANANYA, "c01", withVideos({ "c01-s1-l2": "not-an-id" }))).rejects.toMatchObject({ code: "youtube" });
    await saveCurriculum(db, ANANYA, "c01", withVideos({ "c01-s1-l1": PREVIEW_YT, "c01-s1-l2": YT, "c01-s1-l3": YT }));
    const rows = await db.select({ id: t.lessons.id, youtubeId: t.lessons.youtubeId, type: t.lessons.type }).from(t.lessons).where(eq(t.lessons.courseId, "c01"));
    expect(rows.find((r) => r.id === "c01-s1-l2")?.youtubeId).toBe(YT);
    expect(rows.find((r) => r.id === "c01-s1-l3")).toMatchObject({ youtubeId: null }); // c01-s1-l3 is not a video lesson
    await expect(db.update(t.lessons).set({ youtubeId: "bad" }).where(eq(t.lessons.id, "c01-s1-l2"))).rejects.toThrow(); // the database refuses it too
  });

  it("the id is in the studio's data, never in the public catalogue or a learner's data", async () => {
    invalidatePublic();
    const pub = (await getPublicSnapshot(db)).body;
    expect(pub).not.toContain(YT);
    expect(pub).not.toContain(PREVIEW_YT);
    expect(JSON.stringify(await myLearning(db, PRIYA.id))).not.toContain(YT);
    const studio = await listStudioCourses(db, ANANYA);
    expect(studio.courses.find((c) => c.id === "c01")!.sections.flatMap((s) => s.lessons).find((l) => l.id === "c01-s1-l2")?.youtubeId).toBe(YT);
  });

  it("an enrolled learner and the course's instructor get the id, scrambled", async () => {
    const play = await video.lessonPlayback(db, PRIYA, "c01-s1-l2");
    expect(JSON.stringify(play)).not.toContain(YT);
    expect(unscrambleId(play.v)).toBe(YT);
    expect(unscrambleId((await video.lessonPlayback(db, ANANYA, "c01-s1-l2")).v)).toBe(YT);
  });

  it("visitors, people without access and other instructors are refused", async () => {
    await expect(video.lessonPlayback(db, null, "c01-s1-l2")).rejects.toMatchObject({ status: 401 });
    await expect(video.lessonPlayback(db, STRANGER, "c01-s1-l2")).rejects.toMatchObject({ status: 403 });
    await expect(video.lessonPlayback(db, MEENA, "c01-s1-l2")).rejects.toMatchObject({ status: 403 });
  });

  it("a preview lesson of a live course plays for anyone; once the course is not live, only for those with access", async () => {
    expect(unscrambleId((await video.lessonPlayback(db, null, "c01-s1-l1")).v)).toBe(PREVIEW_YT);
    await db.update(t.courses).set({ status: "draft" }).where(eq(t.courses.id, "c01"));
    await expect(video.lessonPlayback(db, null, "c01-s1-l1")).rejects.toMatchObject({ status: 401 });
    await db.update(t.courses).set({ status: "published" }).where(eq(t.courses.id, "c01"));
  });

  it("a lesson without a video says so", async () => {
    await saveCurriculum(db, ANANYA, "c01", withVideos({ "c01-s1-l1": PREVIEW_YT, "c01-s1-l2": undefined }));
    await expect(video.lessonPlayback(db, PRIYA, "c01-s1-l2")).rejects.toMatchObject({ code: "no_video" });
    await expect(video.lessonPlayback(db, PRIYA, "nope")).rejects.toMatchObject({ code: "not_found" });
  });
});

describe("live sessions on YouTube Live: stream while it runs, then the same video as the recording", () => {
  const LIVE = "LiVe_strm-1";
  const VIKRAM = { id: "u-vikram", permissions: perms("instructor") };
  const RAJESH = { id: "u-rajesh", permissions: new Set<string>() }; // holds a ticket for s04 (paid, hosted by Vikram)
  const s04Start = () => new Date(state.sessions.find((x) => x.id === "s04")!.startsAt);

  it("hosts set the YouTube Live link; only hosts and session managers see it with the session", async () => {
    await expect(saveSession(db, VIKRAM, "s04", { ...inputOf("s04"), youtubeId: "nope" })).rejects.toMatchObject({ code: "youtube" });
    await expect(saveSession(db, ANANYA, "s04", { ...inputOf("s04"), youtubeId: LIVE })).rejects.toMatchObject({ status: 403 });
    await saveSession(db, VIKRAM, "s04", { ...inputOf("s04"), youtubeId: LIVE });
    expect((await studioSessions(db, VIKRAM)).sessions.find((x) => x.id === "s04")).toMatchObject({ youtubeId: LIVE, hasStream: true });
    invalidatePublic();
    const pub = (await getPublicSnapshot(db)).body;
    expect(pub).not.toContain(LIVE);
    expect(JSON.parse(pub).sessions.find((x: { id: string }) => x.id === "s04").hasStream).toBe(true);
    expect(JSON.stringify(await mySessions(db, RAJESH.id))).not.toContain(LIVE);
  });

  it("the stream is for seat holders from 30 minutes before the start, and for hosts at any time", async () => {
    const early = new Date(s04Start().getTime() - 60 * 60_000);
    const soon = new Date(s04Start().getTime() - 20 * 60_000);
    await expect(video.streamPlayback(db, RAJESH, "s04", early)).rejects.toMatchObject({ code: "not_open" });
    expect(unscrambleId((await video.streamPlayback(db, RAJESH, "s04", soon)).v)).toBe(LIVE);
    expect(unscrambleId((await video.streamPlayback(db, VIKRAM, "s04", early)).v)).toBe(LIVE);
    await expect(video.streamPlayback(db, STRANGER, "s04", soon)).rejects.toMatchObject({ status: 403 });
    await expect(video.streamPlayback(db, PRIYA, "s01", soon)).rejects.toMatchObject({ code: "no_video" }); // s01 has no stream
  });

  it("ending the session makes the same video the recording, for ticket holders only on a paid session", async () => {
    await expect(video.recordingPlayback(db, RAJESH, "s04")).rejects.toMatchObject({ code: "no_video" }); // not ended yet
    await endSession(db, VIKRAM, "s04");
    expect((await db.select().from(t.liveSessions).where(eq(t.liveSessions.id, "s04")))[0].recordingAvailable).toBe(true);
    await expect(video.streamPlayback(db, RAJESH, "s04")).rejects.toMatchObject({ code: "ended" });
    expect(unscrambleId((await video.recordingPlayback(db, RAJESH, "s04")).v)).toBe(LIVE);
    await expect(video.recordingPlayback(db, STRANGER, "s04")).rejects.toMatchObject({ status: 403 });
  });

  it("a session ended without a stream has no recording", async () => {
    await endSession(db, ANANYA, "s01");
    expect((await db.select().from(t.liveSessions).where(eq(t.liveSessions.id, "s01")))[0].recordingAvailable).toBe(false);
    await expect(video.recordingPlayback(db, PRIYA, "s01")).rejects.toMatchObject({ code: "no_video" });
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
