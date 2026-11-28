import { route } from "~/server/api";
import { getPublicSnapshot } from "~/server/catalogue/cache";

export const dynamic = "force-dynamic";

/** The data every public page needs. Cached for a minute, with an ETag so an unchanged copy costs almost nothing. */
export const GET = route({}, async ({ req, db }) => {
  const { body, etag } = await getPublicSnapshot(db);
  const headers = { etag, "cache-control": "public, max-age=0, s-maxage=60, stale-while-revalidate=300" };
  if (req.headers.get("if-none-match") === etag) return new Response(null, { status: 304, headers });
  return new Response(body, { status: 200, headers: { "content-type": "application/json", ...headers } });
});
