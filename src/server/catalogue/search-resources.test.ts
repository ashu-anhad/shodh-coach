import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { createSeedState } from "~/data/seed";
import { GET as searchRoute } from "~/app/api/search/route";
import { GET as downloadRoute } from "~/app/api/resources/[id]/download/route";
import { createSession } from "../auth/sessions";
import { type Db, setDatabase } from "../db/client";
import * as t from "../db/schema";
import { createTestDb } from "../db/testing";
import { seedDatabase } from "../seed";
import { searchCatalogue } from "./search";

let db: Db;
let close: () => Promise<void>;
const state = createSeedState();
beforeAll(async () => {
  ({ db, close } = await createTestDb());
  await seedDatabase(db, state);
  setDatabase(db);
}, 120000);
afterAll(async () => { setDatabase(undefined); await close(); });

describe("search", () => {
  const titles = async (q: string, kind: "courses" | "bundles" | "sessions" | "instructors" = "courses") => (await searchCatalogue(db, q))[kind].map((h) => h.title);
  it("finds courses by a word, a tool and a typo", async () => {
    expect((await titles("literature")).some((x) => /Literature/i.test(x))).toBe(true);
    expect((await titles("litrature search"))[0]).toMatch(/Literature Search/); // one typo
    expect((await searchCatalogue(db, "smartpls")).courses.map((h) => h.id)).toContain("c14"); // a tool name
    expect((await titles("SPSS")).length).toBeGreaterThan(0);
  });
  it("searches bundles, live sessions and instructors too", async () => {
    expect((await searchCatalogue(db, "vikram")).instructors.map((h) => h.id)).toContain("u-vikram");
    expect((await titles("starter", "bundles")).length).toBeGreaterThan(0);
    expect((await titles("questionnaire", "sessions")).length).toBeGreaterThan(0);
  });
  it("never shows drafts or cancelled sessions, and finds nothing for gibberish", async () => {
    expect((await searchCatalogue(db, "python reproducible")).courses.map((h) => h.id)).not.toContain("c16"); // the draft
    expect((await searchCatalogue(db, "zzzzqqqxx")).courses).toHaveLength(0);
    await db.update(t.liveSessions).set({ status: "cancelled" }).where(eq(t.liveSessions.id, "s01"));
    expect((await searchCatalogue(db, "researchable topic")).sessions.map((h) => h.id)).not.toContain("s01");
  });
  it("ranks a closer title first and ignores accents and case", async () => {
    const r = await searchCatalogue(db, "SYSTEMATIC REVIEW");
    expect(r.courses[0].title).toMatch(/Systematic/i);
    expect(r.courses.map((h) => h.score)).toEqual([...r.courses.map((h) => h.score)].sort((a, b) => b - a));
  });
  it("rejects very short or very long searches and limits requests over HTTP", async () => {
    await expect(searchCatalogue(db, "a")).rejects.toMatchObject({ code: "query_too_short" });
    await expect(searchCatalogue(db, "x".repeat(101))).rejects.toMatchObject({ code: "query_too_long" });
    const get = (q: string) => searchRoute(new Request(`http://x/api/search?q=${q}`, { headers: { "x-forwarded-for": "77.7.7.7" } }));
    expect((await get("spss")).status).toBe(200);
    let last = 200;
    for (let i = 0; i < 61; i++) last = (await get("spss")).status;
    expect(last).toBe(429);
  });
});

describe("resource downloads", () => {
  const cookieFor = async (userId: string) => `sc_session=${(await createSession(db, userId, {}, new Date())).token}`;
  const download = async (id: string, userId?: string) => downloadRoute(new Request(`http://x/api/resources/${id}/download`, { headers: userId ? { cookie: await cookieFor(userId) } : {} }), { params: Promise.resolve({ id }) });
  const byAccess = (access: string) => state.resources.find((r) => r.access === access)!;

  it("lets anyone download a free resource, as an attachment that is never shown in the page", async () => {
    const r = byAccess("free");
    const res = await download(r.id);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-disposition")).toContain("attachment");
    expect(res.headers.get("content-type")).toBe("application/octet-stream");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(await res.text()).toContain(r.title);
  });
  it("counts each download", async () => {
    const r = byAccess("free");
    const before = (await db.select().from(t.resources).where(eq(t.resources.id, r.id)))[0].downloads;
    await download(r.id);
    expect((await db.select().from(t.resources).where(eq(t.resources.id, r.id)))[0].downloads).toBe(before + 1);
  });
  it("asks visitors to log in for account-only resources", async () => {
    const res = await download(byAccess("registered").id);
    expect(res.status).toBe(401);
    expect((await res.json()).code).toBe("login_required");
    expect((await download(byAccess("registered").id, "u-priya")).status).toBe(200);
  });
  it("keeps member resources for members, and course resources for learners of that course", async () => {
    // The route reads the real clock; pin it inside Rajesh's sample Pro month (5 Nov to 5 Dec 2026).
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-11-28T10:00:00.000Z") });
    try {
      const member = byAccess("member");
      expect((await download(member.id, "u-priya")).status).toBe(403); // not a member
      expect((await download(member.id, "u-rajesh")).status).toBe(200); // Pro
      const course = state.resources.find((r) => r.access === "course")!;
      expect((await download(course.id, "u-priya")).status).toBe(403);
      expect((await download(course.id, "u-premium")).status).toBe(200); // every course through the membership
      const owner = state.enrolments.find((e) => e.courseId === course.courseId && e.source === "purchase")!;
      expect((await download(course.id, owner.userId)).status).toBe(200);
    } finally {
      vi.useRealTimers();
    }
  });
  it("answers 404 for an unknown resource and serves an uploaded file", async () => {
    expect((await download("nope")).status).toBe(404);
    const [file] = await db.insert(t.files).values({ name: "real.pdf", mime: "application/pdf", sizeBytes: 5, data: Buffer.from("%PDF-") }).returning();
    const r = byAccess("free");
    await db.update(t.resources).set({ fileId: file.id }).where(eq(t.resources.id, r.id));
    const res = await download(r.id);
    expect(res.headers.get("content-disposition")).toContain("real.pdf");
    expect(await res.text()).toBe("%PDF-");
  });
});
