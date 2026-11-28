import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { bootstrapDatabase } from "./bootstrap";
import { buildPublicSnapshot } from "./catalogue/snapshot";
import type { Db } from "./db/client";
import * as t from "./db/schema";
import { createTestDb } from "./db/testing";
import { MASTER_COURSE_IDS, seedMasterCourses, seededSummary } from "./seedCourses";

let db: Db;
let close: () => Promise<void>;
beforeAll(async () => { ({ db, close } = await createTestDb()); await bootstrapDatabase(db); }, 60000);
afterAll(async () => { await close(); });

const PALLAVI = { name: "Pallavi Singh", email: "Singhpallavi738@gmail.com" };

describe("master courses", () => {
  it("publishes one course per stage, taught by the given instructor, with honest numbers", async () => {
    const r = await seedMasterCourses(db, PALLAVI);
    expect(r.added).toHaveLength(MASTER_COURSE_IDS.length);
    const [user] = await db.select().from(t.users).where(eq(t.users.id, r.instructorId));
    expect(user).toMatchObject({ email: "singhpallavi738@gmail.com", fullName: "Pallavi Singh", passwordHash: null });
    expect(user.roles).toContain("instructor");
    const snap = await buildPublicSnapshot(db);
    expect(snap.courses).toHaveLength(MASTER_COURSE_IDS.length);
    expect(new Set(snap.courses.map((c) => c.stageId)).size).toBe(MASTER_COURSE_IDS.length);
    for (const c of snap.courses) {
      expect(c).toMatchObject({ status: "published", rating: 0, ratingCount: 0, enrolmentCount: 0, badges: ["new"], instructorIds: [r.instructorId] });
      expect(c.compareAtPaise).toBeUndefined();
    }
    expect(snap.users.find((u) => u.id === r.instructorId)?.fullName).toBe("Pallavi Singh");
    expect((await seededSummary(db)).every((c) => c.lessons > 0)).toBe(true);
    expect(await db.select().from(t.quizzes)).not.toHaveLength(0);
  });

  it("is safe to run again and keeps edits", async () => {
    await db.update(t.courses).set({ title: "Edited title" }).where(eq(t.courses.id, "c02"));
    const again = await seedMasterCourses(db, PALLAVI);
    expect(again.added).toEqual([]);
    expect((await db.select().from(t.courses).where(eq(t.courses.id, "c02")))[0].title).toBe("Edited title");
    expect(await db.select().from(t.users)).toHaveLength(1);
  });
});
