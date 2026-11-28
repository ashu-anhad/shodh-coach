import { mutate, store } from "../store";
import type { SupportTicket, TicketCategory, User } from "../types";
import { AppError, delay, nowIso, uid } from "./base";

const PRIORITY: Record<TicketCategory, SupportTicket["priority"]> = { payment: "high", access: "high", technical: "normal", account: "normal", other: "low" };
export const TICKET_CATEGORY: Record<TicketCategory, string> = { payment: "Payment or refund", access: "Course access", technical: "Technical problem", account: "Account", other: "Something else" };

function me(): User {
  const s = store.getState();
  const user = s.users.find((u) => u.id === s.sessionUserId);
  if (!user) throw new AppError("unauthenticated", "Log in to continue.", 401);
  return user;
}

/** Support tickets are for non-academic problems: payments, access, technical issues (FR-SUP-21). */
export async function createTicket(input: { category: TicketCategory; subject: string; message: string }): Promise<SupportTicket> {
  await delay(250);
  const user = me();
  if (input.subject.trim().length < 5) throw new AppError("subject_required", "Add a short subject (5 characters or more).", 422);
  if (input.message.trim().length < 10) throw new AppError("message_required", "Describe the problem in a sentence or two (10 characters).", 422);
  const at = nowIso();
  let ticket!: SupportTicket;
  mutate((d) => {
    const next = d.tickets.reduce((m, t) => Math.max(m, Number(t.ticketNo.replace("TK-", ""))), 0) + 1;
    ticket = {
      id: uid("t"), ticketNo: `TK-${String(next).padStart(4, "0")}`, userId: user.id, category: input.category, priority: PRIORITY[input.category], subject: input.subject.trim(),
      status: "open", createdAt: at, updatedAt: at, messages: [{ id: uid("tm"), by: user.id, byName: user.fullName, role: "learner", text: input.message.trim(), createdAt: at }],
    };
    d.tickets.unshift(ticket);
    d.mailbox.unshift({ id: uid("m"), to: user.email, createdAt: at, subject: `We received your request ${ticket.ticketNo}`, body: "We reply within 1 working day.", link: `/tickets/${ticket.ticketNo}` });
  });
  return ticket;
}

export async function replyToTicket(ticketId: string, text: string): Promise<void> {
  await delay(150);
  const user = me();
  if (text.trim().length < 2) throw new AppError("too_short", "Write a reply.", 422);
  mutate((d) => {
    const t = d.tickets.find((x) => x.id === ticketId && x.userId === user.id);
    if (!t || t.status === "closed") return;
    t.messages.push({ id: uid("tm"), by: user.id, byName: user.fullName, role: "learner", text: text.trim(), createdAt: nowIso() });
    t.status = "open";
    t.updatedAt = nowIso();
  });
}

export async function closeTicket(ticketId: string): Promise<void> {
  await delay(120);
  const user = me();
  mutate((d) => {
    const t = d.tickets.find((x) => x.id === ticketId && x.userId === user.id);
    if (t) {
      t.status = "closed";
      t.updatedAt = nowIso();
    }
  });
}

/** A support agent's reply. The admin screen (round 7) uses this; the ticket page has a prototype control meanwhile. */
export async function staffReplyTicket(ticketId: string, staffId: string, text: string, status: SupportTicket["status"] = "pending"): Promise<void> {
  await delay(200);
  mutate((d) => {
    const t = d.tickets.find((x) => x.id === ticketId);
    const staff = d.users.find((u) => u.id === staffId);
    if (!t || !staff) return;
    t.messages.push({ id: uid("tm"), by: staff.id, byName: staff.fullName, role: "staff", text: text.trim(), createdAt: nowIso() });
    t.status = status;
    t.updatedAt = nowIso();
    d.notifications.unshift({ id: uid("n"), userId: t.userId, category: "support", title: `Reply on ${t.ticketNo}`, body: t.subject, href: `/tickets/${t.ticketNo}`, createdAt: nowIso(), read: false });
  });
}
