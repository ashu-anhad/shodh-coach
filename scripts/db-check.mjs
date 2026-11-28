// Checks the database connection and the security setup. Run: npm run db:check
import postgres from "postgres";
import { directUrl } from "./db-url.mjs";

const url = directUrl();
if (!url) {
  console.error("No database settings. Fill DB_HOST and DB_PASSWORD (or DATABASE_DIRECT_URL) in .env.local, see .env.example.");
  process.exit(2);
}
const sql = postgres(url, { max: 1, prepare: false, connect_timeout: 15 });
const line = (ok, text) => console.log(`${ok ? "PASS" : "FAIL"}  ${text}`);
let failed = 0;
try {
  const [{ version }] = await sql`select version() as version`;
  line(true, `connected: ${version.split(",")[0]}`);
  const ext = (await sql`select extname from pg_extension`).map((r) => r.extname);
  for (const e of ["pg_trgm", "unaccent"]) { const ok = ext.includes(e); line(ok, `extension ${e}`); if (!ok) failed++; }
  const tables = await sql`select c.relname, c.relrowsecurity as rls from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r' and c.relname not like '\_\_drizzle%'`;
  line(tables.length > 0, `${tables.length} tables in the public schema`);
  const open = tables.filter((t) => !t.rls).map((t) => t.relname);
  line(open.length === 0, open.length ? `row-level security is OFF on: ${open.join(", ")}` : "row-level security is on for every table");
  if (open.length || tables.length === 0) failed++;
  const grants = await sql`select grantee, count(*)::int as n from information_schema.role_table_grants where table_schema = 'public' and grantee in ('anon', 'authenticated') group by grantee`;
  line(grants.length === 0, grants.length ? `public API roles still have grants: ${JSON.stringify(grants)}` : "anon and authenticated roles have no table grants");
  if (grants.length) failed++;
  const [{ n }] = await sql`select count(*)::int as n from counters`.catch(() => [{ n: -1 }]);
  line(n >= 4, `document counters seeded (${n})`);
} catch (e) {
  line(false, `connection failed: ${e.message}`);
  failed++;
} finally {
  await sql.end();
}
process.exit(failed ? 1 : 0);
