import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { ROLE_PERMISSIONS } from "~/data/roles";
import { permissionsFor } from "./auth/users";
import { bootstrapDatabase } from "./bootstrap";
import type { Db } from "./db/client";
import * as t from "./db/schema";
import { createTestDb } from "./db/testing";

let db: Db;
let close: () => Promise<void>;
beforeAll(async () => { ({ db, close } = await createTestDb()); }, 60000);
afterAll(async () => { await close(); });

describe("bootstrap of a new database", () => {
  it("loads permissions, stages, categories and plans, and nothing about people or courses", async () => {
    const first = await bootstrapDatabase(db);
    expect(first.rolePermissions).toBe(Object.values(ROLE_PERMISSIONS).flat().length);
    expect(first.stages).toBeGreaterThan(0);
    expect(first.plans).toBeGreaterThan(0);
    expect(await permissionsFor(db, ["super_admin"])).toEqual(new Set(ROLE_PERMISSIONS.super_admin));
    expect(await db.select().from(t.users)).toHaveLength(0);
    expect(await db.select().from(t.courses)).toHaveLength(0);
  });

  it("can run again without touching what is there", async () => {
    const [plan] = await db.select().from(t.plans).limit(1);
    await db.update(t.plans).set({ name: "Edited by staff" });
    expect(await bootstrapDatabase(db)).toEqual({ rolePermissions: 0, stages: 0, categories: 0, plans: 0 });
    expect((await db.select().from(t.plans).limit(1))[0]).toMatchObject({ id: plan.id, name: "Edited by staff" });
  });
});
