// Publishes the master courses (one per PhD stage) taught by one instructor, on the database in .env.local.
// Safe to run again (existing courses are skipped). Run: npm run db:seed-courses -- "Full Name" email@example.com
// Other prototype courses by id: add --courses=c00 (comma-separated), e.g. the free "PhD Roadmap in 60 Minutes".
import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";

import * as schema from "../src/server/db/schema";
import { MASTER_COURSE_IDS, seedMasterCourses } from "../src/server/seedCourses";
import { directUrl } from "./db-url.mjs";

const args = process.argv.slice(2);
const [name, email] = args.filter((a) => !a.startsWith("--"));
const only = args.find((a) => a.startsWith("--courses="))?.split("=")[1].split(",").map((x) => x.trim()).filter(Boolean);
if (!name || !email?.includes("@")) {
  console.error('Usage: npm run db:seed-courses -- "Full Name" email@example.com [--courses=c00,c01]');
  process.exit(2);
}
const url = directUrl();
if (!url) {
  console.error("No database settings in .env.local (DB_HOST and DB_PASSWORD).");
  process.exit(2);
}
const client = postgres(url, { max: 1, prepare: false, connect_timeout: 15 });
try {
  const r = await seedMasterCourses(drizzle(client, { schema }) as never, { name, email }, only ?? MASTER_COURSE_IDS);
  console.log(`Instructor ${name} <${email}> (${r.instructorId}).`);
  console.log(r.added.length ? `Published ${r.added.length} courses: ${r.added.join(", ")}` : "No new courses (all already there).");
  if (r.skipped.length) console.log(`Skipped (already there): ${r.skipped.join(", ")}`);
} finally {
  await client.end();
}
