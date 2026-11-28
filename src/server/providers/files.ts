import { eq } from "drizzle-orm";

import { AppError } from "~/lib/errors";
import type { Db } from "../db/client";
import { files } from "../db/schema";
import type { FileStore } from "./types";

export const MAX_FILE_BYTES = 4 * 1024 * 1024; // launch limit on this hosting; see docs/backend-plan.md D3
const ALLOWED = /\.(png|jpe?g|gif|pdf|docx?|xlsx?|pptx?|csv|sav|spv|txt|zip)$/i;

/** Files kept in PostgreSQL (BRD section 22). Type and size are checked here, whoever calls it. */
export function dbFileStore(db: Db): FileStore {
  return {
    async put({ name, mime, data, ownerId }) {
      if (!ALLOWED.test(name)) throw new AppError("bad_file_type", "This file type is not allowed.", 422);
      if (data.length > MAX_FILE_BYTES) throw new AppError("file_too_large", `Files can be at most ${MAX_FILE_BYTES / 1024 / 1024} MB.`, 413);
      const [row] = await db.insert(files).values({ name, mime, sizeBytes: data.length, data, ownerId }).returning({ id: files.id });
      return { id: row.id };
    },
    async get(id) {
      const [row] = await db.select().from(files).where(eq(files.id, id)).limit(1);
      return row ? { id: row.id, name: row.name, mime: row.mime, data: Buffer.from(row.data) } : null; // some drivers return plain bytes
    },
    async remove(id) { await db.delete(files).where(eq(files.id, id)); },
  };
}
