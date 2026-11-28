import { drizzle } from "drizzle-orm/postgres-js";
import type { PgDatabase } from "drizzle-orm/pg-core";
import postgres from "postgres";

import { AppError } from "~/lib/errors";
import { databaseUrl, loadEnv } from "../env";
import * as schema from "./schema";

/** Works with the real driver and with the in-memory one used in tests. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Db = PgDatabase<any, typeof schema>;

// Kept on globalThis because Next.js can load this file more than once (startup hook and routes).
const g = globalThis as unknown as { __db?: Db };

/** Tests point the app at an in-memory database. */
export function setDatabase(db: Db | undefined) {
  g.__db = db;
}

/**
 * The shared database connection. `prepare: false` is required behind Supabase's transaction pooler, and a small
 * pool is enough because each serverless instance handles few requests at once.
 */
export function getDb(): Db {
  if (g.__db) return g.__db;
  const url = databaseUrl(loadEnv());
  if (!url) throw new AppError("db_not_configured", "The database is not configured.", 503);
  g.__db = drizzle(postgres(url, { max: 3, prepare: false, idle_timeout: 20, connect_timeout: 10 }), { schema });
  return g.__db;
}
