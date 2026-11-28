import { route } from "~/server/api";
import { getPublicSnapshot } from "~/server/catalogue/cache";

export const dynamic = "force-dynamic";

/**
 * The data every public page needs, with an ETag so an unchanged copy costs almost nothing. Browsers always ask again
 * (`no-cache`, answered with a 304 when nothing changed): with stale-while-revalidate in the browser, Chrome served the
 * cached copy and the read never finished. Vercel's CDN alone may keep it for a minute.
 */
export const GET = route({}, async ({ req, db }) => {
  const { body, etag } = await getPublicSnapshot(db);
  const headers = { etag, "cache-control": "public, no-cache", "vercel-cdn-cache-control": "max-age=60, stale-while-revalidate=300" };
  if (req.headers.get("if-none-match") === etag) return new Response(null, { status: 304, headers });
  return new Response(body, { status: 200, headers: { "content-type": "application/json", ...headers } });
});
