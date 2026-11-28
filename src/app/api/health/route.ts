import { sql } from "drizzle-orm";

import { AppError } from "~/lib/errors";
import { route } from "~/server/api";

export const dynamic = "force-dynamic";

/** Is the app up, and can it reach the database? Safe to expose: it returns no data. */
export const GET = route({}, async ({ db }) => {
  const started = Date.now();
  try {
    await Promise.race([db.execute(sql`select 1`), new Promise((_, reject) => setTimeout(() => reject(new Error("timeout")), 4000))]);
  } catch {
    throw new AppError("db_unreachable", "The database is not reachable.", 503);
  }
  return { status: "ok", database: "ok", latencyMs: Date.now() - started, time: new Date().toISOString() };
});
