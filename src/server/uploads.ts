import type { ZodType } from "zod";

import { AppError } from "~/lib/errors";
import { checkFiles, MAX_FILE_MB } from "~/lib/support";
import type { Db } from "./db/client";
import { dbFileStore } from "./providers/files";

export interface Upload { name: string; mime: string; data: Buffer }

/**
 * Reads a form with a JSON `data` field and up to three `files` (a doubt, a mentoring booking). The whole request is capped at
 * the launch file limit (decision D3) before it is read, and the files are checked with the same rules as the browser.
 */
export async function readAttachmentForm<B>(req: Request, schema: ZodType<B>): Promise<{ body: B; files: Upload[] }> {
  const length = Number(req.headers.get("content-length") ?? 0);
  if (length > MAX_FILE_MB * 1024 * 1024 + 200_000) throw new AppError("file_too_large", `The files together can be at most ${MAX_FILE_MB} MB.`, 413);
  if (!(req.headers.get("content-type") ?? "").includes("multipart/form-data")) throw new AppError("unsupported_media_type", "Send the request as a form.", 415);
  let form: FormData;
  try { form = await req.formData(); } catch { throw new AppError("invalid_input", "The form could not be read.", 400); }
  const raw = form.get("data");
  let json: unknown;
  try { json = JSON.parse(typeof raw === "string" ? raw : ""); } catch { throw new AppError("invalid_json", "The request is not valid.", 400); }
  const parsed = schema.safeParse(json);
  if (!parsed.success) throw new AppError("invalid_input", parsed.error.issues[0]?.message ?? "Check the details and try again.", 422);
  const files: Upload[] = [];
  for (const f of form.getAll("files")) {
    if (!(f instanceof File) || f.size === 0) continue;
    files.push({ name: f.name.slice(0, 200), mime: f.type || "application/octet-stream", data: Buffer.from(await f.arrayBuffer()) });
  }
  const problem = checkFiles(files.map((f) => ({ name: f.name, size: f.data.length })));
  if (problem) throw new AppError("bad_file", problem, 422);
  return { body: parsed.data, files };
}

/** Stores the files; returns their ids in the same order. */
export async function storeUploads(db: Db, files: Upload[], ownerId: string): Promise<string[]> {
  const store = dbFileStore(db);
  const ids: string[] = [];
  for (const f of files) ids.push((await store.put({ ...f, ownerId })).id);
  return ids;
}

/** A stored file sent as a download, never shown in the browser (SEC-09). */
export async function downloadStored(db: Db, fileId: string | undefined) {
  const file = fileId ? await dbFileStore(db).get(fileId) : null;
  if (!file) throw new AppError("not_found", "File not found.", 404);
  return new Response(new Uint8Array(file.data), { headers: { "content-type": "application/octet-stream", "content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(file.name)}`, "x-content-type-options": "nosniff", "cache-control": "private, no-store" } });
}

/** The attachment number from a URL; anything odd is simply not found. */
export function fileIndex(param: string | undefined): number {
  const n = Number(param);
  if (!Number.isInteger(n) || n < 0 || n > 9) throw new AppError("not_found", "File not found.", 404);
  return n;
}
