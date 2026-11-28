// Loads the reference data a new database needs (role permissions, PhD stages, categories, membership plans), with no
// people, courses or demo content. Safe to run again. Run once on a new production database: npm run db:bootstrap
import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";

import * as schema from "../src/server/db/schema";
import { bootstrapDatabase } from "../src/server/bootstrap";
import { directUrl } from "./db-url.mjs";

const url = directUrl();
if (!url) {
  console.error("No database settings in .env.local (DB_HOST and DB_PASSWORD).");
  process.exit(2);
}
const client = postgres(url, { max: 1, prepare: false, connect_timeout: 15 });
try {
  const added = await bootstrapDatabase(drizzle(client, { schema }) as never);
  console.log(`Added: ${added.rolePermissions} role permissions, ${added.stages} stages, ${added.categories} categories, ${added.plans} plans (existing rows left as they were).`);
} finally {
  await client.end();
}
