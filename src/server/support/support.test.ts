import { and, eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createSeedState } from "~/data/seed";
import { createSession } from "../auth/sessions";
import { type Db, setDatabase } from "../db/client";
import * as t from "../db/schema";
import { createTestDb } from "../db/testing";
import { handlers as jobHandlers } from "../jobs/handlers";
import { runJobs } from "../jobs/runner";
import { dbFileStore } from "../providers/files";
import { fixedClock, MockEmail, MockGoogle, MockMessages, MockPayments, MockVideo } from "../providers/mock";
import type { Providers } from "../providers/types";
import { seedDatabase } from "../seed";
import * as doubts from "./doubts";
import { istMonthStart } from "./plan";
import * as tickets from "./tickets";

let db: Db;
let close: () => Promise<void>;
const state = createSeedState();
const NOW = new Date("2026-11-28T10:00:00.000Z");
const HOUR = 3600e3;
const viewer = (id: string, ...permissions: string[]) => ({ id, permissions: new Set(permissions) });
const ANANYA = viewer("u-ananya", "course.manage_own", "doubt.answer", "assignment.grade"); // teaches c00 and c01
const MEENA = viewer("u-meena", "course.manage_own", "doubt.answer", "assignment.grade"); // teaches c03 and c04
const TA = viewer("u-ta", "doubt.answer", "assignment.grade");
const SUPPORT = viewer("u-support", "support.manage", "user.view");
const question = "How do I choose between a t-test and Mann-Whitney here?";

const emailsTo = async (to: string, subject: string) => db.select().from(t.jobs).where(sql`${t.jobs.kind} = 'email.send' and ${t.jobs.payload}->>'to' = ${to} and ${t.jobs.payload}->>'subject' like ${`%${subject}%`}`);
const doubtRow = async (id: string) => (await db.select().from(t.doubts).where(eq(t.doubts.id, id)))[0];

beforeAll(async () => {
  ({ db, close } = await createTestDb());
  await seedDatabase(db, state);
  setDatabase(db);
  await db.insert(t.users).values(["s-a", "s-b"].map((id) => ({ id, email: `${id}@example.in`, fullName: `Scholar ${id}`, emailVerified: true, onboarded: true, policiesAccepted: true })));
}, 120000);
afterAll(async () => { setDatabase(undefined); await close(); });

describe("doubts (FR-SUP-01..08)", () => {
  it("a course doubt needs live access to the course, and the lesson must be in it", async () => {
    const d = await doubts.postDoubt(db, "u-priya", { courseId: "c01", lessonId: "c01-s1-l1", text: question }, [], NOW);
    expect(d).toMatchObject({ status: "open", courseId: "c01", category: "course", dueAt: new Date(NOW.getTime() + 48 * HOUR).toISOString() });
    await expect(doubts.postDoubt(db, "u-priya", { courseId: "c08", text: question }, [], NOW)).rejects.toMatchObject({ status: 403 });
    await expect(doubts.postDoubt(db, "u-priya", { courseId: "c01", lessonId: "c08-s1-l1", text: question }, [], NOW)).rejects.toMatchObject({ status: 404 });
    await expect(doubts.postDoubt(db, "u-priya", { courseId: "c01", text: "short" }, [], NOW)).rejects.toMatchObject({ code: "too_short" });
  });

  it("general questions count against the plan's monthly quota; members get the shorter answer target", async () => {
    for (let i = 0; i < 3; i++) await doubts.postDoubt(db, "s-a", { title: `General question ${i}`, text: question }, [], NOW);
    await expect(doubts.postDoubt(db, "s-a", { title: "One too many", text: question }, [], NOW)).rejects.toMatchObject({ status: 429, code: "quota_reached" });
    // Course questions stay unlimited; next month the quota starts again.
    await db.insert(t.enrolments).values({ userId: "s-a", courseId: "c03", source: "free", startsAt: NOW, status: "active" });
    await doubts.postDoubt(db, "s-a", { courseId: "c03", text: question }, [], NOW);
    expect(await doubts.postDoubt(db, "s-a", { title: "December question", text: question }, [], new Date("2026-11-30T19:00:00.000Z"))).toBeTruthy(); // 1 Dec in IST
    const pro = await doubts.postDoubt(db, "u-rajesh", { title: "Pro question", text: question }, [], NOW);
    expect(pro.dueAt).toBe(new Date(NOW.getTime() + 24 * HOUR).toISOString());
    expect(istMonthStart(new Date("2026-11-30T19:00:00.000Z")).toISOString()).toBe("2026-11-30T18:30:00.000Z");
  });

  it("instructors answer general questions and their own courses; TAs and support answer all", async () => {
    const d = await doubts.postDoubt(db, "u-priya", { courseId: "c01", text: question }, [], NOW);
    await expect(doubts.staffReply(db, MEENA, d.id, "Look at the distribution first.", NOW)).rejects.toMatchObject({ status: 404 });
    await expect(doubts.staffReply(db, viewer("u-priya"), d.id, "I answer myself.", NOW)).rejects.toMatchObject({ status: 404 });
    const answered = await doubts.staffReply(db, ANANYA, d.id, "Check normality first, then decide.", NOW);
    expect(answered).toMatchObject({ status: "answered", assigneeId: "u-ananya" });
    expect(answered.replies.at(-1)).toMatchObject({ role: "staff", byName: "Dr. Ananya Rao" });
    expect(await emailsTo("priya@demo.shodhcoach.in", "Your doubt was answered")).not.toHaveLength(0);
    expect((await doubts.staffReply(db, TA, d.id, "Adding a reading on this.", NOW)).replies).toHaveLength(2);

    const inbox = await doubts.staffDoubts(db, MEENA);
    expect(inbox.doubts.every((x) => !x.courseId || ["c03", "c04"].includes(x.courseId))).toBe(true);
    expect(inbox.doubts.some((x) => !x.courseId)).toBe(true);
    expect((await doubts.staffDoubts(db, TA)).doubts.some((x) => x.courseId === "c01")).toBe(true);
    expect(inbox.users.length).toBeGreaterThan(0);
  });

  it("the learner rates, reopens and resolves; a reopened doubt gets a new deadline", async () => {
    const d = await doubts.postDoubt(db, "u-priya", { courseId: "c03", text: question }, [], NOW);
    await expect(doubts.rateDoubt(db, "u-priya", d.id, "helpful", NOW)).rejects.toMatchObject({ code: "no_answer" });
    await doubts.staffReply(db, MEENA, d.id, "Use Mann-Whitney for skewed data.", NOW);
    const later = new Date(NOW.getTime() + 10 * HOUR);
    const reopened = await doubts.rateDoubt(db, "u-priya", d.id, "not_helpful", later);
    expect(reopened).toMatchObject({ status: "reopened", rating: "not_helpful", dueAt: new Date(later.getTime() + 48 * HOUR).toISOString() });
    await doubts.staffReply(db, MEENA, d.id, "Here is a worked example.", later);
    expect((await doubts.rateDoubt(db, "u-priya", d.id, "helpful", later)).status).toBe("resolved");
    expect((await doubts.replyToDoubt(db, "u-priya", d.id, "One more thing.", later)).status).toBe("reopened");
    await expect(doubts.replyToDoubt(db, "s-b", d.id, "Not my doubt.", later)).rejects.toMatchObject({ status: 404 });
    await expect(doubts.resolveDoubt(db, "s-b", d.id)).rejects.toMatchObject({ status: 404 });
  });

  it("support assigns and escalates; the assignee must answer doubts", async () => {
    const d = await doubts.postDoubt(db, "s-b", { title: "Where do I start?", text: question }, [], NOW);
    await expect(doubts.assignDoubt(db, SUPPORT, d.id, { assigneeId: "s-a" })).rejects.toMatchObject({ code: "assignee" });
    expect(await doubts.assignDoubt(db, SUPPORT, d.id, { assigneeId: "u-ta", escalate: true })).toMatchObject({ assigneeId: "u-ta", escalated: true });
    expect(await db.select().from(t.auditLog).where(and(eq(t.auditLog.action, "doubt.escalated"), eq(t.auditLog.entity, `Doubt ${d.id}`)))).toHaveLength(1);
    expect(await db.select().from(t.notifications).where(and(eq(t.notifications.userId, "u-ta"), eq(t.notifications.title, "A doubt was assigned to you")))).toHaveLength(1);
  });

  it("attachments are stored and only the asker and people who may answer can download them", async () => {
    const file = { name: "output.spv", mime: "application/octet-stream", data: Buffer.from("spss output") };
    const d = await doubts.postDoubt(db, "u-priya", { courseId: "c01", text: question }, [file], NOW);
    expect(d.attachmentUrls).toEqual([`/api/doubts/${d.id}/files/0`]);
    expect(await (await doubts.doubtFile(db, viewer("u-priya"), d.id, 0)).text()).toBe("spss output");
    expect((await doubts.doubtFile(db, ANANYA, d.id, 0)).status).toBe(200);
    await expect(doubts.doubtFile(db, MEENA, d.id, 0)).rejects.toMatchObject({ status: 404 });
    await expect(doubts.doubtFile(db, viewer("s-a"), d.id, 0)).rejects.toMatchObject({ status: 404 });
  });
});

describe("answer deadlines (FR-SUP-04): the escalation job runs once", () => {
  it("escalates waiting doubts past their deadline once, tells support, and leaves answered ones alone", async () => {
    const [late] = await db.insert(t.doubts).values({ userId: "s-b", title: "Late question", text: question, status: "open", createdAt: NOW, dueAt: new Date(NOW.getTime() + 48 * HOUR) }).returning();
    const answered = await doubts.postDoubt(db, "u-priya", { courseId: "c04", text: question }, [], NOW);
    await doubts.staffReply(db, MEENA, answered.id, "Answered in time.", NOW);
    const t0 = new Date(NOW.getTime() + 72 * HOUR);
    const clock = fixedClock(t0);
    const providers = { clock, email: new MockEmail(), messages: new MockMessages(), payments: new MockPayments(), video: new MockVideo(), files: dbFileStore(db), google: new MockGoogle() } as Providers;
    await db.update(t.schedules).set({ enabled: false });
    await db.update(t.schedules).set({ nextRunAt: t0, enabled: true }).where(eq(t.schedules.name, "doubt-sla"));
    const runs = await Promise.all([runJobs(db, jobHandlers, providers, 1000), runJobs(db, jobHandlers, providers, 1000), doubts.escalateOverdue(db, t0)]);
    expect(runs.slice(0, 2).every((r) => typeof r !== "number" && r.failed === 0)).toBe(true);
    expect(await doubts.escalateOverdue(db, t0)).toBe(0);
    expect((await doubtRow(late.id)).escalated).toBe(true);
    expect((await doubtRow(answered.id)).escalated).toBe(false);
    expect(await db.select().from(t.auditLog).where(and(eq(t.auditLog.action, "doubt.sla_breached"), eq(t.auditLog.entity, `Doubt ${late.id}`)))).toHaveLength(1);
    expect(await db.select().from(t.notifications).where(and(eq(t.notifications.userId, "u-support"), eq(t.notifications.title, "Doubt overdue"), eq(t.notifications.body, "Late question")))).toHaveLength(1);
    expect(await emailsTo("support@shodhcoach.in", "past the answer deadline")).not.toHaveLength(0);
  });
});

describe("support tickets (FR-SUP-21, FR-ADM-21)", () => {
  it("numbers carry on from the existing tickets without gaps, even when two arrive at once", async () => {
    const [a, b] = await Promise.all([
      tickets.createTicket(db, "s-a", { category: "payment", subject: "Charged twice", message: "My card was charged twice for one order." }, NOW),
      tickets.createTicket(db, "s-b", { category: "other", subject: "A question", message: "How do certificates work for paths?" }, NOW),
    ]);
    expect([a.ticketNo, b.ticketNo].sort()).toEqual(["TK-0008", "TK-0009"]);
    expect(a.priority).toBe("high");
    expect(b.priority).toBe("low");
    expect(await emailsTo("s-a@example.in", `We received your request ${a.ticketNo}`)).toHaveLength(1);
    await expect(tickets.createTicket(db, "s-a", { category: "payment", subject: "x", message: "My card was charged twice." }, NOW)).rejects.toMatchObject({ code: "subject_required" });
  });

  it("the learner and support talk; internal notes never reach the learner; a closed ticket takes no replies", async () => {
    const tk = await tickets.createTicket(db, "s-a", { category: "access", subject: "Course locked", message: "My course says locked after paying." }, NOW);
    await expect(tickets.replyToTicket(db, "s-b", tk.id, "Hi")).rejects.toMatchObject({ status: 404 });
    const replied = await tickets.staffReplyTicket(db, SUPPORT, tk.id, "We have unlocked it. Please check.", "pending", NOW);
    expect(replied).toMatchObject({ status: "pending", assigneeId: "u-support" });
    expect(await emailsTo("s-a@example.in", `Reply on ${tk.ticketNo}`)).toHaveLength(1);
    await tickets.addInternalNote(db, SUPPORT, tk.id, "Enrolment was revoked by mistake.", NOW);
    expect((await tickets.supportDesk(db)).tickets.find((x) => x.id === tk.id)?.internalNotes).toHaveLength(1);
    const mine = (await tickets.myTickets(db, "s-a")).find((x) => x.id === tk.id)!;
    expect(mine.internalNotes).toBeUndefined();
    expect(JSON.stringify(mine)).not.toContain("revoked by mistake");
    expect((await tickets.replyToTicket(db, "s-a", tk.id, "Works now, thanks.", NOW)).status).toBe("open");
    await expect(tickets.updateTicket(db, SUPPORT, tk.id, { assigneeId: "s-b" }, NOW)).rejects.toMatchObject({ code: "assignee" });
    expect(await tickets.updateTicket(db, SUPPORT, tk.id, { priority: "low", status: "resolved" }, NOW)).toMatchObject({ priority: "low", status: "resolved" });
    await tickets.closeTicket(db, "s-a", tk.id, NOW);
    await expect(tickets.replyToTicket(db, "s-a", tk.id, "One more", NOW)).rejects.toMatchObject({ code: "closed" });
    expect(await db.select().from(t.auditLog).where(eq(t.auditLog.entity, `Ticket ${tk.ticketNo}`))).toHaveLength(1);
  });
});

describe("over HTTP, through the route files", () => {
  const headersFor = (session?: { token: string; csrfToken: string }) => {
    const h: Record<string, string> = { host: "app.test", origin: "http://app.test" };
    if (session) Object.assign(h, { cookie: `sc_session=${session.token}`, "x-csrf-token": session.csrfToken });
    return h;
  };

  it("posts a doubt with a file as a form; staff routes check the permission", async () => {
    const [postRoute, mineRoute, inboxRoute, deskRoute] = await Promise.all([import("~/app/api/doubts/route"), import("~/app/api/me/support/route"), import("~/app/api/studio/doubts/route"), import("~/app/api/admin/support/route")]);
    const learner = await createSession(db, "u-priya", {}, new Date());
    const form = new FormData();
    form.set("data", JSON.stringify({ courseId: "c01", text: question }));
    form.append("files", new File(["%PDF-1.4"], "chapter.pdf", { type: "application/pdf" }));
    const res = await postRoute.POST(new Request("http://app.test/api/doubts", { method: "POST", headers: headersFor(learner), body: form }));
    expect(res.status).toBe(200);
    const { doubt } = await res.json();
    expect(doubt.attachments).toEqual(["chapter.pdf"]);
    const mine = await (await mineRoute.GET(new Request("http://app.test/api/me/support", { headers: headersFor(learner) }))).json();
    expect(mine.doubts.some((d: { id: string }) => d.id === doubt.id)).toBe(true);
    expect(mine.doubts.every((d: { userId: string }) => d.userId === "u-priya")).toBe(true);
    expect(mine.tickets.every((x: { userId: string; internalNotes?: unknown }) => x.userId === "u-priya" && x.internalNotes === undefined)).toBe(true);
    expect((await inboxRoute.GET(new Request("http://app.test/api/studio/doubts", { headers: headersFor(learner) }))).status).toBe(403);
    expect((await deskRoute.GET(new Request("http://app.test/api/admin/support", { headers: headersFor(learner) }))).status).toBe(403);
    const ta = await createSession(db, "u-ta", {}, new Date());
    expect((await inboxRoute.GET(new Request("http://app.test/api/studio/doubts", { headers: headersFor(ta) }))).status).toBe(200);
    expect((await deskRoute.GET(new Request("http://app.test/api/admin/support", { headers: headersFor(ta) }))).status).toBe(403);
    const big = new FormData();
    big.set("data", JSON.stringify({ courseId: "c01", text: question }));
    big.append("files", new File([new Uint8Array(5 * 1024 * 1024)], "huge.pdf"));
    expect((await postRoute.POST(new Request("http://app.test/api/doubts", { method: "POST", headers: headersFor(learner), body: big }))).status).toBeGreaterThanOrEqual(413);
  });
});
