import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

import { PGlite } from "@electric-sql/pglite";
import { pg_trgm } from "@electric-sql/pglite/contrib/pg_trgm";
import { unaccent } from "@electric-sql/pglite/contrib/unaccent";
import { drizzle } from "drizzle-orm/pglite";

import type { Db } from "./client";
import * as schema from "./schema";

/** A fresh in-memory PostgreSQL with every migration applied, for integration tests. Call close() when done. */
export async function createTestDb(): Promise<{ db: Db; close: () => Promise<void> }> {
  const pg = new PGlite({ extensions: { pg_trgm, unaccent } });
  const dir = join(process.cwd(), "drizzle");
  for (const f of readdirSync(dir).filter((x) => x.endsWith(".sql")).sort()) {
    for (const stmt of readFileSync(join(dir, f), "utf8").split("--> statement-breakpoint")) if (stmt.trim()) await pg.exec(stmt);
  }
  await pg.exec("set search_path to public, extensions");
  return { db: drizzle(pg, { schema }) as unknown as Db, close: () => pg.close() };
}

export { rowsOf } from "./rows";
