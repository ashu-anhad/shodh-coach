import { sql } from "drizzle-orm";

import { AppError } from "~/lib/errors";
import type { Db } from "../db/client";
import { rowsOf } from "../db/rows";

/**
 * Fixed-window counters kept in PostgreSQL (BRD: no Redis). One atomic statement increments the counter, or starts a
 * new window when the old one has run out, so two requests at once cannot both slip under the limit.
 */
export async function hit(db: Db, key: string, windowSec: number, now: Date): Promise<number> {
  const at = now.toISOString();
  const res = await db.execute(sql`
    insert into rate_limit_counters (key, count, window_start) values (${key}, 1, ${at}::timestamptz)
    on conflict (key) do update set
      count = case when rate_limit_counters.window_start <= ${at}::timestamptz - make_interval(secs => ${windowSec}) then 1 else rate_limit_counters.count + 1 end,
      window_start = case when rate_limit_counters.window_start <= ${at}::timestamptz - make_interval(secs => ${windowSec}) then ${at}::timestamptz else rate_limit_counters.window_start end
    returning count`);
  return rowsOf<{ count: number }>(res)[0].count;
}

/** The current count in the open window, without counting this call. */
export async function peek(db: Db, key: string, windowSec: number, now: Date): Promise<number> {
  const res = await db.execute(sql`select count from rate_limit_counters where key = ${key} and window_start > ${now.toISOString()}::timestamptz - make_interval(secs => ${windowSec})`);
  return rowsOf<{ count: number }>(res)[0]?.count ?? 0;
}

export async function clear(db: Db, key: string) {
  await db.execute(sql`delete from rate_limit_counters where key = ${key}`);
}

/** Counts the call and refuses it with 429 once the limit is passed. */
export async function limit(db: Db, key: string, max: number, windowSec: number, now: Date, message = "Too many attempts. Please try again later.") {
  if ((await hit(db, key, windowSec, now)) > max) throw new AppError("rate_limited", message, 429);
}

/**
 * The caller's address for rate limits. On Vercel the first x-forwarded-for entry is set by the platform (clients cannot
 * forge it); elsewhere put the app behind a proxy that does the same.
 */
export function clientIp(req: Request): string {
  return (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "unknown";
}
