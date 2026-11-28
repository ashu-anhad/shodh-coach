import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";

import { AppError } from "~/lib/errors";
import { TICKET_CATEGORY, TICKET_PRIORITY, ticketNo } from "~/lib/support";
import type { SupportTicket, TicketCategory } from "~/lib/types";
import { recordAudit } from "../audit";
import { nextNumber } from "../commerce/ledger";
import type { Db } from "../db/client";
import * as t from "../db/schema";
import { notifyUser, queueEmail, userById } from "../messages";
import type { Viewer } from "./doubts";

type TicketRow = typeof t.tickets.$inferSelect;
type MessageRow = typeof t.ticketMessages.$inferSelect;
const STATUSES = ["open", "pending", "resolved", "closed"] as const;

/** Internal notes are for staff only: `staff` decides whether they are included. */
export const toTicket = (x: TicketRow, msgs: MessageRow[], staff = false): SupportTicket => {
  const mine = msgs.filter((m) => m.ticketId === x.id);
  return {
    id: x.id, ticketNo: x.ticketNo, userId: x.userId, category: x.category as TicketCategory, priority: x.priority as SupportTicket["priority"], subject: x.subject, status: x.status as SupportTicket["status"],
    assigneeId: x.assigneeId ?? undefined, createdAt: x.createdAt.toISOString(), updatedAt: x.updatedAt.toISOString(),
    messages: mine.filter((m) => !m.internal).map((m) => ({ id: m.id, by: m.authorId, byName: m.authorName, role: m.role as "learner" | "staff", text: m.text, createdAt: m.createdAt.toISOString() })),
    ...(staff ? { internalNotes: mine.filter((m) => m.internal).map((m) => ({ id: m.id, by: m.authorId, byName: m.authorName, text: m.text, createdAt: m.createdAt.toISOString() })) } : {}),
  };
};

async function withMessages(db: Db, rows: TicketRow[], staff = false) {
  const msgs = rows.length ? await db.select().from(t.ticketMessages).where(inArray(t.ticketMessages.ticketId, rows.map((x) => x.id))).orderBy(asc(t.ticketMessages.createdAt)) : [];
  return rows.map((x) => toTicket(x, msgs, staff));
}
async function one(db: Db, id: string, staff = false) {
  const [x] = await db.select().from(t.tickets).where(eq(t.tickets.id, id)).limit(1);
  return (await withMessages(db, [x], staff))[0];
}

// ---- The learner (FR-SUP-21) ----

/** A ticket for a non-academic problem. Payment and access problems are high priority. Numbers come from a gapless counter. */
export async function createTicket(db: Db, userId: string, input: { category: TicketCategory; subject: string; message: string }, now = new Date()): Promise<SupportTicket> {
  const subject = input.subject.trim();
  const message = input.message.trim();
  if (!(input.category in TICKET_CATEGORY)) throw new AppError("category", "Choose what the problem is about.", 422);
  if (subject.length < 5 || subject.length > 140) throw new AppError("subject_required", "Add a short subject (5 characters or more).", 422);
  if (message.length < 10) throw new AppError("message_required", "Describe the problem in a sentence or two (10 characters).", 422);
  const user = await userById(db, userId);
  const id = await db.transaction(async (tx) => {
    const no = ticketNo(await nextNumber(tx, "ticket"));
    const [x] = await tx.insert(t.tickets).values({ ticketNo: no, userId, category: input.category, priority: TICKET_PRIORITY[input.category], subject, status: "open", createdAt: now, updatedAt: now }).returning({ id: t.tickets.id });
    await tx.insert(t.ticketMessages).values({ ticketId: x.id, authorId: userId, authorName: user.fullName, role: "learner", text: message.slice(0, 10_000), createdAt: now });
    await queueEmail(tx, user.email, "support.ticket_received", { name: user.fullName, ticketNo: no }, now);
    return x.id;
  });
  return one(db, id);
}

async function ownTicket(tx: Db, userId: string, id: string) {
  const [x] = await tx.select().from(t.tickets).where(eq(t.tickets.id, id)).for("update").limit(1);
  if (!x || x.userId !== userId) throw new AppError("not_found", "Ticket not found.", 404);
  return x;
}

export async function replyToTicket(db: Db, userId: string, id: string, text: string, now = new Date()): Promise<SupportTicket> {
  const body = text.trim();
  if (body.length < 2) throw new AppError("too_short", "Write a reply.", 422);
  await db.transaction(async (tx) => {
    const x = await ownTicket(tx, userId, id);
    if (x.status === "closed") throw new AppError("closed", "This ticket is closed. Open a new one if you still need help.", 409);
    const user = await userById(tx, userId);
    await tx.insert(t.ticketMessages).values({ ticketId: id, authorId: userId, authorName: user.fullName, role: "learner", text: body.slice(0, 10_000), createdAt: now });
    await tx.update(t.tickets).set({ status: "open", updatedAt: now }).where(eq(t.tickets.id, id));
  });
  return one(db, id);
}

export async function closeTicket(db: Db, userId: string, id: string, now = new Date()): Promise<SupportTicket> {
  await db.transaction(async (tx) => {
    await ownTicket(tx, userId, id);
    await tx.update(t.tickets).set({ status: "closed", updatedAt: now }).where(eq(t.tickets.id, id));
  });
  return one(db, id);
}

export async function myTickets(db: Db, userId: string) {
  return withMessages(db, await db.select().from(t.tickets).where(eq(t.tickets.userId, userId)).orderBy(desc(t.tickets.updatedAt)));
}

// ---- Support staff (FR-ADM-21) ----

async function ticketFor(tx: Db, id: string) {
  const [x] = await tx.select().from(t.tickets).where(eq(t.tickets.id, id)).for("update").limit(1);
  if (!x) throw new AppError("not_found", "Ticket not found.", 404);
  return x;
}

/** A reply to the learner; "pending" means waiting for them. They are told in the app and by email. */
export async function staffReplyTicket(db: Db, actor: Viewer, id: string, text: string, status: "open" | "pending" | "resolved" = "pending", now = new Date()): Promise<SupportTicket> {
  const body = text.trim();
  if (body.length < 3) throw new AppError("too_short", "Write a reply.", 422);
  await db.transaction(async (tx) => {
    const x = await ticketFor(tx, id);
    const [staff, learner] = await Promise.all([userById(tx, actor.id), userById(tx, x.userId)]);
    await tx.insert(t.ticketMessages).values({ ticketId: id, authorId: actor.id, authorName: staff.fullName, role: "staff", text: body.slice(0, 10_000), createdAt: now });
    await tx.update(t.tickets).set({ status, updatedAt: now, assigneeId: x.assigneeId ?? actor.id }).where(eq(t.tickets.id, id));
    await notifyUser(tx, x.userId, "support", `Reply on ${x.ticketNo}`, x.subject, `/tickets/${x.ticketNo}`);
    await queueEmail(tx, learner.email, "support.ticket_reply", { name: learner.fullName, ticketNo: x.ticketNo, subject: x.subject, reply: body }, now);
  });
  return one(db, id, true);
}

export async function addInternalNote(db: Db, actor: Viewer, id: string, text: string, now = new Date()): Promise<SupportTicket> {
  const body = text.trim();
  if (body.length < 3) throw new AppError("too_short", "Write the note.", 422);
  await db.transaction(async (tx) => {
    await ticketFor(tx, id);
    const staff = await userById(tx, actor.id);
    await tx.insert(t.ticketMessages).values({ ticketId: id, authorId: actor.id, authorName: staff.fullName, role: "staff", internal: true, text: body.slice(0, 10_000), createdAt: now });
  });
  return one(db, id, true);
}

export async function updateTicket(db: Db, actor: Viewer, id: string, patch: { assigneeId?: string | null; priority?: SupportTicket["priority"]; status?: SupportTicket["status"] }, now = new Date()): Promise<SupportTicket> {
  if (patch.status && !STATUSES.includes(patch.status)) throw new AppError("status", "Choose a status.", 422);
  await db.transaction(async (tx) => {
    const x = await ticketFor(tx, id);
    if (patch.assigneeId) {
      const a = await userById(tx, patch.assigneeId);
      if (!a || !a.roles.some((r) => r === "support" || r === "super_admin")) throw new AppError("assignee", "Choose a support team member.", 422);
      if (a.id !== x.assigneeId) await notifyUser(tx, a.id, "support", `${x.ticketNo} was assigned to you`, x.subject, "/admin/support");
    }
    const set = { ...(patch.assigneeId !== undefined ? { assigneeId: patch.assigneeId } : {}), ...(patch.priority ? { priority: patch.priority } : {}), ...(patch.status ? { status: patch.status } : {}), updatedAt: now };
    await tx.update(t.tickets).set(set).where(eq(t.tickets.id, id));
    await recordAudit(tx, { actorId: actor.id, action: "ticket.updated", entity: `Ticket ${x.ticketNo}`, detail: Object.entries(patch).map(([k, v]) => `${k}=${v ?? "none"}`).join(", ") });
  });
  return one(db, id, true);
}

/** The support desk, one page at a time: open and waiting tickets first (high priority on top), then the rest by last change. */
export async function supportDesk(db: Db, opts: { status?: string; q?: string; page?: number; size?: number } = {}) {
  const size = Math.min(100, Math.max(1, opts.size ?? 30));
  const page = Math.max(1, opts.page ?? 1);
  const pattern = opts.q ? `%${opts.q.replace(/[%_\\]/g, "\\$&")}%` : null;
  const where = and(
    opts.status && STATUSES.includes(opts.status as never) ? eq(t.tickets.status, opts.status) : undefined,
    pattern ? sql`(${t.tickets.ticketNo} ilike ${pattern} or ${t.tickets.subject} ilike ${pattern} or exists (select 1 from ${t.users} u where u.id = ${t.tickets.userId} and (u.full_name ilike ${pattern} or u.email ilike ${pattern})))` : undefined,
  );
  const [rows, [{ n }]] = await Promise.all([
    db.select().from(t.tickets).where(where).orderBy(sql`${t.tickets.status} in ('open', 'pending') desc`, sql`${t.tickets.priority} = 'high' desc`, asc(t.tickets.updatedAt)).limit(size).offset((page - 1) * size),
    db.select({ n: sql<number>`count(*)::int` }).from(t.tickets).where(where),
  ]);
  const people = [...new Set(rows.flatMap((x) => [x.userId, ...(x.assigneeId ? [x.assigneeId] : [])]))];
  const team = sql`${t.users.roles} && array['support', 'super_admin']::role[]`;
  const users = await db.select({ id: t.users.id, fullName: t.users.fullName, email: t.users.email, roles: t.users.roles }).from(t.users).where(people.length ? sql`${inArray(t.users.id, people)} or ${team}` : team);
  return { tickets: await withMessages(db, rows, true), users, total: n, page, size };
}
