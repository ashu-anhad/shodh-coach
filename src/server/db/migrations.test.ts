import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

import { PGlite } from "@electric-sql/pglite";
import { pg_trgm } from "@electric-sql/pglite/contrib/pg_trgm";
import { unaccent } from "@electric-sql/pglite/contrib/unaccent";
import { getTableName, is } from "drizzle-orm";
import { PgTable } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";

import * as schema from "./schema";

/** Runs every migration file, in order, on an in-memory PostgreSQL, so a SQL mistake fails here and not on Supabase. */
const dir = join(process.cwd(), "drizzle");
const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();

async function migrated() {
  const db = new PGlite({ extensions: { pg_trgm, unaccent } });
  for (const f of files) {
    for (const stmt of readFileSync(join(dir, f), "utf8").split("--> statement-breakpoint")) if (stmt.trim()) await db.exec(stmt);
  }
  return db;
}

// Each test runs every migration on a fresh database; under a full parallel test run that can take longer than the default 5 s.
describe("database migrations", { timeout: 30_000 }, () => {
  it("apply cleanly and create every table in the schema", async () => {
    const db = await migrated();
    const { rows } = await db.query<{ tablename: string }>("select tablename from pg_tables where schemaname = 'public'");
    const have = new Set(rows.map((r) => r.tablename));
    const want = Object.values(schema).filter((x) => is(x, PgTable)).map((t) => getTableName(t as PgTable));
    expect(want.length).toBeGreaterThan(45);
    expect(want.filter((t) => !have.has(t))).toEqual([]);
    await db.close();
  });

  it("turn on row-level security for every table and seed the document counters", async () => {
    const db = await migrated();
    const { rows } = await db.query<{ relname: string; relrowsecurity: boolean }>("select c.relname, c.relrowsecurity from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r'");
    expect(rows.filter((r) => !r.relrowsecurity).map((r) => r.relname)).toEqual([]);
    const counters = await db.query<{ name: string }>("select name from counters order by name");
    expect(counters.rows.map((r) => r.name)).toEqual(["credit_note", "invoice", "order", "ticket"]);
    await db.close();
  });

  it("enforce the rules the plan relies on", async () => {
    const db = await migrated();
    await db.exec("insert into users (id, email, full_name) values ('u1', 'A@x.in', 'A'), ('u2', 'b@x.in', 'B')");
    await expect(db.exec("insert into users (id, email, full_name) values ('u3', 'a@X.IN', 'Dup')")).rejects.toThrow(); // email unique, ignoring case
    await db.exec("insert into stages (id, slug, title, summary) values (1, 's', 'S', 'x')");
    await db.exec("insert into courses (id, slug, title, status) values ('c1', 'c-1', 'Course', 'published')");
    await db.exec("insert into reviews (id, course_id, user_id, author_name, rating, text) values ('r1', 'c1', 'u1', 'A', 5, 'good')");
    await expect(db.exec("insert into reviews (id, course_id, user_id, author_name, rating, text) values ('r2', 'c1', 'u1', 'A', 4, 'again')")).rejects.toThrow(); // one review per learner
    await db.exec("insert into orders (id, order_no, user_id, subtotal_paise, total_paise, billing, invoice_no) values ('o1', 'SC-26-000001', 'u1', 100, 100, '{}', 'SC/2026-27/000001')");
    await expect(db.exec("insert into orders (id, order_no, user_id, subtotal_paise, total_paise, billing, invoice_no) values ('o2', 'SC-26-000002', 'u1', 100, 100, '{}', 'SC/2026-27/000001')")).rejects.toThrow(); // invoice numbers are unique
    await db.exec("insert into webhook_events (id, provider, type, payload) values ('evt_1', 'razorpay', 'payment.captured', '{}')");
    await expect(db.exec("insert into webhook_events (id, provider, type, payload) values ('evt_1', 'razorpay', 'payment.captured', '{}')")).rejects.toThrow(); // a repeated webhook is rejected
    await db.exec("set search_path to public, extensions"); // Supabase already puts extensions on the path
    const fuzzy = await db.query("select title from courses where title % 'Cource'");
    expect(fuzzy.rows).toHaveLength(1); // trigram search works
    await db.close();
  }, 60000);
});
