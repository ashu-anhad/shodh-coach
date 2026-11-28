import type { Db } from "./db/client";
import { auditLog } from "./db/schema";

/** Every staff change leaves a row here. It is append-only: nothing in the app updates or deletes audit rows. */
export async function recordAudit(db: Pick<Db, "insert">, entry: { actorId: string | null; action: string; entity: string; detail?: string }) {
  await db.insert(auditLog).values({ actorId: entry.actorId, action: entry.action, entity: entry.entity, detail: entry.detail ?? "" });
}
