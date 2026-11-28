import { defineConfig } from "drizzle-kit";

import { directUrl } from "./scripts/db-url.mjs";

// Migrations run over the direct connection (not the pooler). Load .env.local with: node --env-file=.env.local
export default defineConfig({
  schema: "./src/server/db/schema.ts",
  out: "./drizzle",
  dialect: "postgresql",
  dbCredentials: { url: directUrl() ?? "postgresql://invalid" },
});
