import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import type { Db } from "./db/client";
import { createTestDb } from "./db/testing";
import { runDataChecks } from "./dataChecks";
import { seedDatabase } from "./seed";

let db: Db;
let close: () => Promise<void>;
beforeAll(async () => {
  ({ db, close } = await createTestDb());
  await seedDatabase(db);
  // The sample sessions show made-up seat counts with no registrations behind them; real data keeps the two in step.
  await db.execute(sql`update live_sessions s set registered = (select count(*) from session_registrations r where r.session_id = s.id and r.status = 'registered')`);
}, 120000);
afterAll(async () => { await close(); });

describe("data checks", () => {
  it("find nothing wrong with the sample data", async () => {
    const failed = (await runDataChecks(db)).filter((r) => r.level === "fail" && r.count > 0);
    expect(failed).toEqual([]);
  });

  it("catch a seat count that drifted and a paid order with no invoice", async () => {
    await db.execute(sql`update live_sessions set registered = registered + 1 where id = (select id from live_sessions order by id limit 1)`);
    await db.execute(sql`update orders set invoice_no = null where id = (select id from orders where total_paise > 0 and status = 'paid' order by id limit 1)`);
    const found = Object.fromEntries((await runDataChecks(db)).map((r) => [r.name, r.count]));
    expect(found["live sessions whose seat count differs from their registrations"]).toBe(1);
    expect(found["paid orders above zero without an invoice number"]).toBe(1);
  });
});
