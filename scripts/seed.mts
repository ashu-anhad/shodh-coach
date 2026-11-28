// Loads the sample data into the database in .env.local. Run: npm run db:seed   (add -- --reset to wipe and reload)
import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";

import * as schema from "../src/server/db/schema";
import { seedDatabase, wipe } from "../src/server/seed";
import { directUrl } from "./db-url.mjs";

const url = directUrl();
if (!url) {
  console.error("No database settings in .env.local (DB_HOST and DB_PASSWORD).");
  process.exit(2);
}
const client = postgres(url, { max: 1, prepare: false });
const db = drizzle(client, { schema });
try {
  const [{ n }] = await client`select count(*)::int as n from users`;
  if (n > 0 && !process.argv.includes("--reset")) {
    console.error(`The database already has ${n} users. Nothing was changed. Run with --reset to wipe it and reload the sample data (development only).`);
    process.exit(1);
  }
  if (n > 0) await wipe(db as never);
  await seedDatabase(db as never);
  const [{ users }] = await client`select count(*)::int as users from users`;
  const [{ courses }] = await client`select count(*)::int as courses from courses`;
  console.log(`Loaded the sample data: ${users} users, ${courses} courses.`);
} finally {
  await client.end();
}
