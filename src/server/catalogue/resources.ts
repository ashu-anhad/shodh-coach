import { and, eq, gt, isNull, or, sql } from "drizzle-orm";

import { AppError } from "~/lib/errors";
import type { Db } from "../db/client";
import * as t from "../db/schema";
import type { SessionUser } from "../api";
import { findUserById } from "../auth/users";

const GRACE_DAYS = 3;

/** Who may download a resource (FR-RES): everyone, logged-in users, members, or learners of one course. */
export async function assertCanDownload(db: Db, resource: typeof t.resources.$inferSelect, user: SessionUser | null, now: Date) {
  if (resource.access === "free") return;
  if (!user) throw new AppError("login_required", "Log in to download this resource.", 401);
  if (resource.access === "registered") return;
  if (resource.access === "member") {
    const [sub] = await db.select().from(t.subscriptions).where(and(eq(t.subscriptions.userId, user.id), sql`${t.subscriptions.status} <> 'expired'`));
    const end = sub ? sub.currentPeriodEnd.getTime() + (sub.status === "active" ? 0 : GRACE_DAYS * 86400e3) : 0;
    if (!sub || end <= now.getTime()) throw new AppError("members_only", "This resource is for members.", 403);
    return;
  }
  const [enrolment] = resource.courseId
    ? await db.select({ id: t.enrolments.id }).from(t.enrolments).where(and(eq(t.enrolments.userId, user.id), eq(t.enrolments.courseId, resource.courseId), eq(t.enrolments.status, "active"), or(isNull(t.enrolments.expiresAt), gt(t.enrolments.expiresAt, now))))
    : [];
  if (!enrolment) throw new AppError("course_required", "This resource is for learners of the course.", 403);
}

/** The bytes to send. Without an uploaded file the prototype's placeholder text is returned, as in demo mode. */
export async function resourceFile(db: Db, id: string, user: SessionUser | null, now = new Date()) {
  const [resource] = await db.select().from(t.resources).where(eq(t.resources.id, id)).limit(1);
  if (!resource) throw new AppError("not_found", "Resource not found.", 404);
  await assertCanDownload(db, resource, user, now);
  await db.update(t.resources).set({ downloads: sql`${t.resources.downloads} + 1` }).where(eq(t.resources.id, id));
  const slug = resource.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
  if (resource.fileId) {
    const [file] = await db.select().from(t.files).where(eq(t.files.id, resource.fileId)).limit(1);
    if (file) return { filename: file.name, data: Buffer.from(file.data) };
  }
  const text = `${resource.title}\n${"=".repeat(resource.title.length)}\n\n${resource.description}\n\n(Placeholder. The real ${resource.format} file is added by the library manager.)\n`;
  return { filename: `${slug}.txt`, data: Buffer.from(text) };
}

export { findUserById };
