import { z } from "zod";

import { route, type Ctx } from "../api";
import { limit } from "../auth/rate";
import { myBookings } from "../live/mentoring";
import { mySessions } from "../live/sessions";
import { fileIndex, readAttachmentForm } from "../uploads";
import * as doubts from "./doubts";
import * as tickets from "./tickets";

const id = z.string().regex(/^[\w-]{1,64}$/);
const me = (c: Ctx<unknown>) => c.user!.id;
const text = z.object({ text: z.string().max(10_000) });
const HOUR = 3600;
/** Per-learner ceilings far above normal use, so a script cannot flood the support team or the database. */
const slowDown = (c: Ctx<unknown>, action: string, max: number) => limit(c.db, `${action}:${me(c)}`, max, HOUR, new Date(), "You are doing that too often. Please wait a while and try again.");
const newDoubt = z.object({ courseId: id.optional(), lessonId: id.optional(), title: z.string().max(200).optional(), category: z.enum(["course", "tools", "writing", "career", "other"]).optional(), text: z.string().max(10_000) });

export const supportHandlers = {
  /** The learner's live sessions, mentoring bookings, doubts and tickets. */
  mine: route({ auth: true }, async (c) => {
    const [live, bookings, myDoubts, myTickets] = await Promise.all([mySessions(c.db, me(c)), myBookings(c.db, me(c)), doubts.myDoubts(c.db, me(c)), tickets.myTickets(c.db, me(c))]);
    return { ...live, bookings, doubts: myDoubts, tickets: myTickets };
  }),

  postDoubt: route({ auth: true }, async (c) => {
    await slowDown(c, "doubt:new", 20);
    const { body, files } = await readAttachmentForm(c.req, newDoubt);
    return { doubt: await doubts.postDoubt(c.db, me(c), body, files) };
  }),
  replyDoubt: route({ auth: true, body: text }, async (c) => { await slowDown(c, "reply", 60); return { doubt: await doubts.replyToDoubt(c.db, me(c), c.params.id, c.body.text) }; }),
  resolveDoubt: route({ auth: true }, async (c) => ({ doubt: await doubts.resolveDoubt(c.db, me(c), c.params.id) })),
  rateDoubt: route({ auth: true, body: z.object({ rating: z.enum(["helpful", "not_helpful"]) }) }, async (c) => ({ doubt: await doubts.rateDoubt(c.db, me(c), c.params.id, c.body.rating) })),
  doubtFile: route({ auth: true }, async (c) => doubts.doubtFile(c.db, c.user!, c.params.id, fileIndex(c.params.n))),

  createTicket: route({ auth: true, body: z.object({ category: z.enum(["payment", "access", "technical", "account", "other"]), subject: z.string().max(200), message: z.string().max(10_000) }) }, async (c) => { await slowDown(c, "ticket:new", 10); return { ticket: await tickets.createTicket(c.db, me(c), c.body) }; }),
  replyTicket: route({ auth: true, body: text }, async (c) => { await slowDown(c, "reply", 60); return { ticket: await tickets.replyToTicket(c.db, me(c), c.params.id, c.body.text) }; }),
  closeTicket: route({ auth: true }, async (c) => ({ ticket: await tickets.closeTicket(c.db, me(c), c.params.id) })),

  // Studio doubt inbox and the support desk
  staffDoubts: route({ permission: ["doubt.answer", "support.manage"] }, async (c) => doubts.staffDoubts(c.db, c.user!)),
  staffReplyDoubt: route({ permission: ["doubt.answer", "support.manage"], body: text }, async (c) => ({ doubt: await doubts.staffReply(c.db, c.user!, c.params.id, c.body.text) })),
  takeDoubt: route({ permission: ["doubt.answer", "support.manage"] }, async (c) => ({ doubt: await doubts.takeDoubt(c.db, c.user!, c.params.id) })),
  assignDoubt: route({ permission: ["support.manage"], body: z.object({ assigneeId: id.nullable().optional(), escalate: z.boolean().optional() }) }, async (c) => ({ doubt: await doubts.assignDoubt(c.db, c.user!, c.params.id, c.body) })),

  supportDesk: route({ permission: ["support.manage"] }, async (c) => {
    const p = new URL(c.req.url).searchParams;
    return tickets.supportDesk(c.db, { status: p.get("status") ?? undefined, q: p.get("q")?.slice(0, 100) || undefined, page: Number(p.get("page")) || 1, size: Number(p.get("size")) || 30 });
  }),
  staffReplyTicket: route({ permission: ["support.manage"], body: z.object({ text: z.string().max(10_000), status: z.enum(["open", "pending", "resolved"]).optional() }) }, async (c) => ({ ticket: await tickets.staffReplyTicket(c.db, c.user!, c.params.id, c.body.text, c.body.status) })),
  ticketNote: route({ permission: ["support.manage"], body: text }, async (c) => ({ ticket: await tickets.addInternalNote(c.db, c.user!, c.params.id, c.body.text) })),
  updateTicket: route({ permission: ["support.manage"], body: z.object({ assigneeId: id.nullable().optional(), priority: z.enum(["low", "normal", "high"]).optional(), status: z.enum(["open", "pending", "resolved", "closed"]).optional() }) }, async (c) => ({ ticket: await tickets.updateTicket(c.db, c.user!, c.params.id, c.body) })),
};
