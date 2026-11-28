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
 * The shared database connection. `prepare: false` is required behind Supabase's transaction pooler. The pool is small
 * (DB_POOL_MAX, default 3): in the B7 load test one instance ran out of CPU long before it ran out of connections.
 */
export function getDb(): Db {
  if (g.__db) return g.__db;
  const env = loadEnv();
  const url = databaseUrl(env);
  if (!url) throw new AppError("db_not_configured", "The database is not configured.", 503);
  // max_pipeline 1: a query waits for a free connection instead of being queued behind one in flight. Supabase's
  // transaction pooler never answers pipelined queries, so with more queries at once than connections they hung forever.
  g.__db = drizzle(postgres(url, { max: env.DB_POOL_MAX, max_pipeline: 1, prepare: false, idle_timeout: 20, connect_timeout: 10 }), { schema });
  return g.__db;
}
