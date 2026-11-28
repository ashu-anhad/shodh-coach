import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

import { PGlite } from "@electric-sql/pglite";
import { pg_trgm } from "@electric-sql/pglite/contrib/pg_trgm";
import { unaccent } from "@electric-sql/pglite/contrib/unaccent";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";

import { renderTemplate } from "../templates";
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

/** Queued emails as they would be sent: each job's template rendered with its variables (for test assertions). */
export async function queuedEmails(db: Db, where?: (e: { to: string; subject: string; text: string; template?: string; runAt: Date }) => boolean) {
  const rows = await db.select().from(schema.jobs).where(eq(schema.jobs.kind, "email.send"));
  const out: { id: string; to: string; subject: string; text: string; template?: string; runAt: Date }[] = [];
  for (const j of rows) {
    const p = j.payload as { to: string; template?: string; vars?: Record<string, string>; subject?: string; text?: string };
    const r = p.vars && p.template ? await renderTemplate(db, p.template, p.vars) : { subject: p.subject ?? "", text: p.text ?? "" };
    const e = { id: j.id, to: p.to, subject: r?.subject ?? "", text: r?.text ?? "", template: p.template, runAt: j.runAt };
    if (!where || where(e)) out.push(e);
  }
  return out;
}
