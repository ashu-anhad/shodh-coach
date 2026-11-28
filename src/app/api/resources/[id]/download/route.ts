import { route } from "~/server/api";
import { resolveSessionUser } from "~/server/auth/sessions";
import { resourceFile } from "~/server/catalogue/resources";

export const dynamic = "force-dynamic";

/** Always sent as a download, never displayed in the browser (SEC-09). */
export const GET = route({}, async ({ req, db, params }) => {
  const user = await resolveSessionUser(req, db);
  const { filename, data } = await resourceFile(db, params.id, user);
  return new Response(new Uint8Array(data), {
    headers: { "content-type": "application/octet-stream", "content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`, "x-content-type-options": "nosniff", "cache-control": "private, no-store" },
  });
});
