import { sql } from "drizzle-orm";

import type { Db } from "../db/client";
import { rowsOf } from "../db/rows";
import { jobs, schedules } from "../db/schema";
import { log } from "../log";
import type { Providers } from "../providers/types";

export const MAX_ATTEMPTS = 5;
const LOCK_MS = 5 * 60_000;
/** 30 s, 1 min, 2 min, 4 min ... between attempts. */
export const backoffMs = (attempt: number) => 30_000 * 2 ** (attempt - 1);

export type JobHandler = (job: { id: string; kind: string; payload: Record<string, unknown>; attempts: number }, ctx: { db: Db; providers: Providers }) => Promise<void>;
export type Handlers = Record<string, JobHandler>;

export async function enqueue(db: Pick<Db, "insert">, kind: string, payload: Record<string, unknown> = {}, runAt = new Date()) {
  const [row] = await db.insert(jobs).values({ kind, payload, runAt }).returning({ id: jobs.id });
  return row.id;
}

interface Claimed { id: string; kind: string; payload: Record<string, unknown>; attempts: number }

/**
 * Takes up to `limit` due jobs. FOR UPDATE SKIP LOCKED means two runners at the same moment never get the same job,
 * and a job left "running" by a crashed runner becomes available again once its lock runs out.
 */
export async function claimDue(db: Db, now: Date, limit = 10): Promise<Claimed[]> {
  const lockedUntil = new Date(now.getTime() + LOCK_MS);
  const res = await db.execute(sql`
    update jobs set status = 'running', attempts = attempts + 1, locked_until = ${lockedUntil.toISOString()}
    where id in (
      select id from jobs
      where (status in ('queued', 'retry') and run_at <= ${now.toISOString()})
         or (status = 'running' and locked_until < ${now.toISOString()})
      order by run_at
      limit ${limit}
      for update skip locked
    )
    returning id, kind, payload, attempts`);
  return rowsOf<Claimed>(res);
}

/** Creates a job each time a recurring schedule is due (renewals, reminders, SLA checks). */
export async function tickSchedules(db: Db, now: Date) {
  return db.transaction(async (tx) => {
    const due = rowsOf<{ name: string; kind: string; every_seconds: number }>(await tx.execute(sql`
      select name, kind, every_seconds from schedules
      where enabled and next_run_at <= ${now.toISOString()} for update skip locked`));
    for (const s of due) {
      await tx.insert(jobs).values({ kind: s.kind, payload: { schedule: s.name }, runAt: now });
      await tx.update(schedules).set({ nextRunAt: new Date(now.getTime() + s.every_seconds * 1000) }).where(sql`${schedules.name} = ${s.name}`);
    }
    return due.length;
  });
}

export interface RunSummary { ran: number; done: number; retried: number; failed: number }

/** One pass: schedules, then due jobs. A handler that throws is retried with back-off, then marked failed. Handlers must be safe to repeat. */
export async function runJobs(db: Db, handlers: Handlers, providers: Providers, limit = 10): Promise<RunSummary> {
  const now = providers.clock.now();
  await tickSchedules(db, now);
  const claimed = await claimDue(db, now, limit);
  const summary: RunSummary = { ran: claimed.length, done: 0, retried: 0, failed: 0 };
  for (const job of claimed) {
    try {
      const handler = handlers[job.kind];
      if (!handler) throw new Error(`No handler for job kind "${job.kind}"`);
      await handler(job, { db, providers });
      await db.update(jobs).set({ status: "done", lockedUntil: null, lastError: null }).where(sql`${jobs.id} = ${job.id}`);
      summary.done++;
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      log(job.attempts >= MAX_ATTEMPTS ? "error" : "warn", job.attempts >= MAX_ATTEMPTS ? "job_failed" : "job_retry", { jobId: job.id, kind: job.kind, attempts: job.attempts, error: message });
      if (job.attempts >= MAX_ATTEMPTS) {
        await db.update(jobs).set({ status: "failed", lockedUntil: null, lastError: message }).where(sql`${jobs.id} = ${job.id}`);
        summary.failed++;
      } else {
        await db.update(jobs).set({ status: "retry", lockedUntil: null, lastError: message, runAt: new Date(now.getTime() + backoffMs(job.attempts)) }).where(sql`${jobs.id} = ${job.id}`);
        summary.retried++;
      }
    }
  }
  return summary;
}
