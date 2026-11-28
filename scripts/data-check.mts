// Read-only data checks on the database in .env.local (money, numbering, seats, coupons, bookings, jobs). Run: npm run db:verify
// Exit code 1 if any "fail" check finds rows; warnings alone exit 0.
import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";

import * as schema from "../src/server/db/schema";
import { runDataChecks } from "../src/server/dataChecks";
import { directUrl } from "./db-url.mjs";

const url = directUrl();
if (!url) {
  console.error("No database settings in .env.local (DB_HOST and DB_PASSWORD).");
  process.exit(2);
}
const client = postgres(url, { max: 1, prepare: false, connect_timeout: 15 });
try {
  await client`set default_transaction_read_only = on`;
  const results = await runDataChecks(drizzle(client, { schema }) as never);
  for (const r of results) {
    const label = r.count === 0 ? "PASS" : r.level === "fail" ? "FAIL" : "WARN";
    console.log(`${label}  ${r.name}${r.count ? ` (${r.count}: ${r.sample.join(", ")}${r.count > r.sample.length ? ", ..." : ""})` : ""}`);
  }
  process.exitCode = results.some((r) => r.level === "fail" && r.count > 0) ? 1 : 0;
} finally {
  await client.end();
}
