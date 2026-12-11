import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createSeedState } from "~/data/seed";
import type { Db } from "../db/client";
import { setDatabase } from "../db/client";
import * as t from "../db/schema";
import { createTestDb } from "../db/testing";
import { seedDatabase } from "../seed";
import { getPublicSnapshot, invalidatePublic } from "./cache";
import { buildPublicSnapshot } from "./snapshot";
import { GET as publicRoute } from "~/app/api/public/route";

let db: Db;
let close: () => Promise<void>;
const state = createSeedState();
beforeAll(async () => {
  ({ db, close } = await createTestDb());
  await seedDatabase(db, state);
  setDatabase(db);
}, 120000);
afterAll(async () => { setDatabase(undefined); await close(); });

describe("public snapshot", () => {
  it("has only published courses, with their full curriculum in order", async () => {
    const snap = await buildPublicSnapshot(db);
    const published = state.courses.filter((c) => c.status === "published");
    expect(snap.courses.map((c) => c.id).sort()).toEqual(published.map((c) => c.id).sort());
    expect(snap.courses.some((c) => c.id === "c16")).toBe(false); // the draft
    const mine = snap.courses.find((c) => c.id === "c05")!;
    const original = state.courses.find((c) => c.id === "c05")!;
    expect(mine.sections.map((s) => s.title)).toEqual(original.sections.map((s) => s.title));
    expect(mine.sections.flatMap((s) => s.lessons.map((l) => l.id))).toEqual(original.sections.flatMap((s) => s.lessons.map((l) => l.id)));
    expect(mine).toMatchObject({ pricePaise: original.pricePaise, rating: original.rating, instructorIds: original.instructorIds, title: original.title });
  });
  it("keeps private data out: emails, passwords, join links, quizzes, orders", async () => {
    const text = JSON.stringify(await buildPublicSnapshot(db));
    expect(text).not.toMatch(/@demo\.shodhcoach\.in/);
    expect(text).not.toMatch(/argon2|passwordHash|Demo@12345/);
    expect(text).not.toContain("meet.example.com"); // join links
    const snap = await buildPublicSnapshot(db);
    expect(snap.sessions.every((s) => s.joinUrl === "")).toBe(true);
    expect(Object.keys(snap)).not.toEqual(expect.arrayContaining(["quizzes", "orders", "enrolments", "tickets"]));
    expect(snap.users.every((u) => u.email === "" && u.password === "")).toBe(true);
    // Only what every invoice prints (GSTIN, state, rate), so checkout can show GST or "not charged"; never the legal name or address.
    expect(Object.keys(snap.settings.tax).sort()).toEqual(["defaultRateBp", "gstin", "stateCode"]);
    expect(snap.reviews.every((r) => !("userId" in r))).toBe(true);
  });
  it("includes the people who teach, with their profiles, and only consented featured testimonials", async () => {
    const snap = await buildPublicSnapshot(db);
    expect(snap.users.map((u) => u.id)).toEqual(expect.arrayContaining(["u-ananya", "u-vikram", "u-meena"]));
    expect(snap.users.find((u) => u.id === "u-priya")).toBeUndefined(); // learners are never public
    expect(snap.instructors.length).toBeGreaterThan(0);
    expect(snap.testimonials.every((x) => x.consent && x.featured)).toBe(true);
    expect(snap.mentors).toHaveLength(state.mentors.length);
    expect(snap.plans.map((p) => p.code)).toEqual(["basic", "pro", "premium"]);
  });
  it("hides unpublished pages and drafts of bundles", async () => {
    await db.update(t.bundles).set({ status: "draft" }).where(eq(t.bundles.id, "b01"));
    expect((await buildPublicSnapshot(db)).bundles.some((b) => b.id === "b01")).toBe(false);
    await db.update(t.bundles).set({ status: "published" }).where(eq(t.bundles.id, "b01"));
    const content = state.siteContent;
    await db.update(t.appSettings).set({ value: { ...content, pages: content.pages.map((p, i) => ({ ...p, published: i !== 0 })) } }).where(eq(t.appSettings.key, "site_content"));
    const pages = (await buildPublicSnapshot(db)).siteContent.pages;
    expect(pages).toHaveLength(content.pages.length - 1);
  });
});

describe("snapshot cache and route", () => {
  it("serves from memory until invalidated, then shows the change", async () => {
    invalidatePublic();
    const first = await getPublicSnapshot(db);
    await db.update(t.courses).set({ title: "A brand new title for testing" }).where(eq(t.courses.id, "c05"));
    expect((await getPublicSnapshot(db)).etag).toBe(first.etag); // still cached
    invalidatePublic();
    const after = await getPublicSnapshot(db);
    expect(after.etag).not.toBe(first.etag);
    expect(after.body).toContain("A brand new title for testing");
  });
  it("answers 304 when the browser already has the current copy, and sets cache headers", async () => {
    invalidatePublic();
    const res = await publicRoute(new Request("http://x/api/public"));
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("public, no-cache"); // browsers always revalidate
    expect(res.headers.get("vercel-cdn-cache-control")).toContain("max-age=60");
    const etag = res.headers.get("etag")!;
    const again = await publicRoute(new Request("http://x/api/public", { headers: { "if-none-match": etag } }));
    expect(again.status).toBe(304);
    expect((await publicRoute(new Request("http://x/api/public", { headers: { "if-none-match": '"old"' } }))).status).toBe(200);
  });
});
