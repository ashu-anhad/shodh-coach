import { createHash } from "node:crypto";

import type { Db } from "../db/client";
import { buildPublicSnapshot } from "./snapshot";

const TTL_MS = 60_000;
interface Cached { body: string; etag: string; at: number }
const g = globalThis as unknown as { __publicSnapshot?: Cached };

/**
 * The public catalogue as JSON, kept in memory for a minute per server instance, and also cacheable by the CDN. Anything that
 * changes public content (publishing a course, editing the site) calls invalidatePublic(), so editors see their change at once.
 */
export async function getPublicSnapshot(db: Db, now = Date.now()): Promise<{ body: string; etag: string }> {
  const hit = g.__publicSnapshot;
  if (hit && now - hit.at < TTL_MS) return hit;
  const body = JSON.stringify(await buildPublicSnapshot(db));
  const next = { body, etag: `"${createHash("sha256").update(body).digest("hex").slice(0, 32)}"`, at: now };
  g.__publicSnapshot = next;
  return next;
}

export function invalidatePublic() {
  g.__publicSnapshot = undefined;
}
