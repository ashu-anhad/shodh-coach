import { z } from "zod";

import { route, type Ctx } from "../api";
import { clientIp, limit } from "../auth/rate";
import { fileIndex, readAttachmentForm } from "../uploads";
import * as mentoring from "./mentoring";
import * as sessions from "./sessions";

const id = z.string().regex(/^[\w-]{1,64}$/);
const me = (c: Ctx<unknown>) => c.user!.id;
const HOUR = 3600;

const sessionInput = z.object({
  title: z.string().max(200), description: z.string().max(5000), type: z.enum(["live_class", "workshop", "webinar", "office_hours", "clinic", "guest_talk", "writing"]),
  startsAt: z.string().max(40), durationMin: z.number().int(), capacity: z.number().int().optional(), access: z.enum(["public", "registered", "course", "paid"]),
  courseId: id.optional(), stageId: z.number().int().optional(), pricePaise: z.number().int().min(0).max(10_000_000).optional(), hostIds: z.array(id).max(10).optional(), joinUrl: z.string().max(500).optional(),
  youtubeId: z.union([z.literal(""), z.string().regex(/^[A-Za-z0-9_-]{11}$/, "That is not a YouTube video link.")]).optional(),
});
const weekly = z.array(z.object({ weekday: z.number().int(), start: z.string().max(5), end: z.string().max(5) })).max(50);
const newBooking = z.object({ mentorId: id, start: z.string().max(40), durationMin: z.union([z.literal(30), z.literal(60)]), agenda: z.string().max(5000), acceptIntegrity: z.boolean(), useCredit: z.boolean() });

export const liveHandlers = {
  // Learners and visitors
  register: route({ optionalAuth: true, body: z.object({ name: z.string().max(120).optional(), email: z.string().max(200).optional() }) }, async (c) => {
    if (!c.user) await limit(c.db, `live:register:ip:${clientIp(c.req)}`, 20, HOUR, new Date(), "Too many registrations from this network. Please try again later.");
    return { registration: await sessions.register(c.db, c.user?.id ?? null, c.params.id, c.body) };
  }),
  cancelRegistration: route({ auth: true }, async (c) => { await sessions.cancelRegistration(c.db, me(c), c.params.id); return { ok: true }; }),
  feedback: route({ auth: true, body: z.object({ rating: z.number().int(), comment: z.string().max(2000) }) }, async (c) => { await sessions.submitFeedback(c.db, me(c), c.params.id, c.body); return { ok: true }; }),

  book: route({ auth: true }, async (c) => {
    await limit(c.db, `book:${me(c)}`, 10, HOUR, new Date(), "Too many bookings in a short time. Please wait a while and try again.");
    const { body, files } = await readAttachmentForm(c.req, newBooking);
    return mentoring.book(c.db, me(c), body, files);
  }),
  cancelBooking: route({ auth: true }, async (c) => mentoring.cancelBooking(c.db, me(c), c.params.id)),
  reschedule: route({ auth: true, body: z.object({ start: z.string().max(40) }) }, async (c) => { await mentoring.rescheduleBooking(c.db, me(c), c.params.id, c.body.start); return { ok: true }; }),
  actionItem: route({ auth: true, body: z.object({ done: z.boolean() }) }, async (c) => { await mentoring.setActionItem(c.db, me(c), c.params.id, c.params.itemId, c.body.done); return { ok: true }; }),
  bookingFile: route({ auth: true }, async (c) => mentoring.bookingFile(c.db, c.user!, c.params.id, fileIndex(c.params.n))),

  // Hosts and session managers
  studioSessions: route({ permission: ["session.manage_own", "session.manage"] }, async (c) => sessions.studioSessions(c.db, c.user!)),
  createSession: route({ permission: ["session.manage_own", "session.manage"], body: sessionInput }, async (c) => ({ id: await sessions.saveSession(c.db, c.user!, null, c.body) })),
  updateSession: route({ permission: ["session.manage_own", "session.manage"], body: sessionInput }, async (c) => ({ id: await sessions.saveSession(c.db, c.user!, c.params.id, c.body) })),
  cancelSession: route({ permission: ["session.manage_own", "session.manage"] }, async (c) => { await sessions.cancelSession(c.db, c.user!, c.params.id); return { ok: true }; }),
  endSession: route({ permission: ["session.manage_own", "session.manage"] }, async (c) => { await sessions.endSession(c.db, c.user!, c.params.id); return { ok: true }; }),
  attendance: route({ permission: ["session.manage_own", "session.manage"], body: z.object({ status: z.enum(["attended", "absent", "registered"]) }) }, async (c) => { await sessions.markAttendance(c.db, c.user!, c.params.id, c.body.status); return { ok: true }; }),

  // Mentors
  mentorDesk: route({ permission: ["mentoring.manage_own"] }, async (c) => mentoring.mentorDesk(c.db, me(c))),
  availability: route({ permission: ["mentoring.manage_own"], body: z.object({ weekly, bufferMin: z.number().int(), maxPerDay: z.number().int(), price30Paise: z.number().int().max(10_000_000), price60Paise: z.number().int().max(10_000_000), meetingUrl: z.string().max(500).optional() }) }, async (c) => {
    await mentoring.saveAvailability(c.db, me(c), c.body);
    return { ok: true };
  }),
  notes: route({ permission: ["mentoring.manage_own"], body: z.object({ notes: z.string().max(10_000), actionItems: z.array(z.string().max(300)).max(20) }) }, async (c) => { await mentoring.addSessionNotes(c.db, me(c), c.params.id, c.body); return { ok: true }; }),
  noShow: route({ permission: ["mentoring.manage_own"] }, async (c) => { await mentoring.markNoShow(c.db, me(c), c.params.id); return { ok: true }; }),
};
