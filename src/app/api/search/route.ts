import { route } from "~/server/api";
import { searchCatalogue } from "~/server/catalogue/search";
import { limit } from "~/server/auth/rate";

export const dynamic = "force-dynamic";

export const GET = route({}, async ({ req, db }) => {
  const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "unknown";
  await limit(db, `search:ip:${ip}`, 60, 60, new Date(), "Too many searches. Please slow down.");
  const q = new URL(req.url).searchParams.get("q") ?? "";
  return searchCatalogue(db, q);
});
