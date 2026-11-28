import { timingSafeEqual } from "node:crypto";

import { AppError } from "~/lib/errors";
import { route } from "~/server/api";
import { loadEnv, need } from "~/server/env";
import { handlers } from "~/server/jobs/handlers";
import { runJobs } from "~/server/jobs/runner";
import { getProviders } from "~/server/providers";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Called every minute by a scheduler (Vercel Cron or Supabase pg_cron). Protected by a shared secret, not by a login. */
export const GET = route({}, async ({ req, db }) => {
  const env = loadEnv();
  const expected = Buffer.from(`Bearer ${need(env, "CRON_SECRET")}`);
  const given = Buffer.from(req.headers.get("authorization") ?? "");
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) throw new AppError("unauthenticated", "Not allowed.", 401);
  return runJobs(db, handlers, getProviders(db, env));
});
