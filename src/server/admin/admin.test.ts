import { and, eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createSeedState } from "~/data/seed";
import { REPORTS, type ReportKey } from "~/lib/reports";
import type { SiteSettings } from "~/lib/types";
import { createSession, resolveSessionToken } from "../auth/sessions";
import { type Db, setDatabase } from "../db/client";
import * as t from "../db/schema";
import { createTestDb, queuedEmails } from "../db/testing";
import { handlers as jobHandlers } from "../jobs/handlers";
import { runJobs } from "../jobs/runner";
import { dbFileStore } from "../providers/files";
import { fixedClock, MockEmail, MockGoogle, MockMessages, MockPayments } from "../providers/mock";
import type { Providers } from "../providers/types";
import { seedDatabase } from "../seed";
import * as content from "./content";
import { adminHandlers } from "./handlers";
import { csvText, listCsv, listPage, parseListQuery } from "./lists";
import { adminData, overview } from "./overview";
import * as people from "./people";
import * as platform from "./platform";
import { runReport } from "./reports";

let db: Db;
let close: () => Promise<void>;
const state = createSeedState();
const NOW = new Date();
const permsOf = (role: string) => new Set(state.rolePermissions[role as keyof typeof state.rolePermissions]);
const ADMIN = { id: "u-admin", permissions: permsOf("super_admin") };
const auditActions = async () => (await db.select({ a: t.auditLog.action }).from(t.auditLog)).map((r) => r.a);
const email = new MockEmail();
const providers = () => ({ clock: fixedClock(new Date()), email, messages: new MockMessages(), payments: new MockPayments(), files: dbFileStore(db), google: new MockGoogle() }) as Providers;
const q = (path: string) => parseListQuery(new URL(`https://x.test${path}`));

beforeAll(async () => {
  ({ db, close } = await createTestDb());
  await seedDatabase(db, state);
  setDatabase(db);
}, 120000);
afterAll(async () => { setDatabase(undefined); await close(); });

describe("reports in SQL (FR-RPT)", () => {
  it("give the same rows and totals as the prototype's reports on the same data", async () => {
    const day = (d: number) => new Date(Date.now() + d * 86400e3).toISOString().slice(0, 10);
    const range = { from: day(-540), to: day(540) }; // the seed data sits around today
    for (const kind of Object.keys(REPORTS) as ReportKey[]) {
      const demo = REPORTS[kind](state, range);
      const server = await runReport(db, kind, range);
      expect(server.columns, kind).toEqual(demo.columns);
      expect(server.rows.map((r) => JSON.stringify(r)).sort(), kind).toEqual(demo.rows.map((r) => JSON.stringify(r)).sort());
      expect(server.summary, kind).toEqual(demo.summary);
    }
  });

  it("checks the range and knows only its own reports", async () => {
    await expect(runReport(db, "sales", { from: "2026-02-01", to: "2026-01-01" })).rejects.toMatchObject({ code: "range" });
    await expect(runReport(db, "sales", { from: "", to: "2026-01-01" })).rejects.toMatchObject({ code: "range" });
    await expect(runReport(db, "secrets", { from: "2026-01-01", to: "2026-01-02" })).rejects.toMatchObject({ status: 404 });
  });
});

describe("every admin route checks the permission on the server", () => {
  const call = (name: string, cookie?: { token: string; csrfToken: string }) => {
    const headers: Record<string, string> = { "content-type": "application/json", host: "app.test", origin: "http://app.test" };
    if (cookie) Object.assign(headers, { cookie: `sc_session=${cookie.token}`, "x-csrf-token": cookie.csrfToken });
    const handler = adminHandlers[name as keyof typeof adminHandlers];
    return handler(new Request("http://app.test/api/admin/x?f.role=learner", { method: "POST", headers, body: "{}" }), { params: Promise.resolve({ id: "u-priya", kind: "users", key: "orders.confirmed", role: "ta" }) });
  };

  it("refuses visitors (401) and learners (403) on every route, whatever the body", async () => {
    const learner = await createSession(db, "u-priya", {}, new Date());
    for (const name of Object.keys(adminHandlers)) {
      expect((await call(name)).status, name).toBe(401);
      expect((await call(name, learner)).status, name).toBe(403);
    }
  });

  it("staff only reach their own areas: finance cannot change users or settings, content managers only the certificate settings", async () => {
    const finance = await createSession(db, "u-finance", {}, new Date());
    for (const name of ["block", "roles", "saveSettings", "saveContent", "saveRole", "user"]) expect((await call(name, finance)).status, name).toBe(403);
    expect(await listPage(db, "orders", permsOf("finance"), q("/?page=1"))).toMatchObject({ page: 1 });
    await expect(listPage(db, "users", permsOf("finance"), q("/"))).rejects.toMatchObject({ status: 403 });
    await expect(listPage(db, "audit", permsOf("content_manager"), q("/"))).rejects.toMatchObject({ status: 403 });
    const cm = await createSession(db, "u-content", {}, new Date());
    const put = (body: unknown) => adminHandlers.saveSettings(new Request("http://app.test/api/admin/settings", { method: "PUT", headers: { "content-type": "application/json", cookie: `sc_session=${cm.token}`, "x-csrf-token": cm.csrfToken }, body: JSON.stringify(body) }));
    expect((await put({ maintenance: { on: true, message: "Down" } })).status).toBe(403);
    expect((await put({ certificate: { signatory: "Dr. A", signatoryTitle: "Director", minCompletionPct: 90 } })).status).toBe(200);
  });
});

describe("users and enrolments (FR-ADM-02..04)", () => {
  it("blocking signs the person out and keeps them out; super admins and yourself cannot be blocked", async () => {
    const s = await createSession(db, "u-rajesh", {}, NOW);
    await people.setBlocked(db, ADMIN, "u-rajesh", true);
    expect(await resolveSessionToken(db, s.token, new Date())).toBeNull();
    expect((await db.select().from(t.sessions).where(eq(t.sessions.userId, "u-rajesh")))).toHaveLength(0);
    await people.setBlocked(db, ADMIN, "u-rajesh", false);
    await expect(people.setBlocked(db, ADMIN, "u-admin", true)).rejects.toMatchObject({ code: "self" });
    await expect(people.setBlocked(db, { id: "u-support", permissions: new Set() }, "u-admin", true)).rejects.toMatchObject({ code: "protected" });
  });

  it("roles change at the next request, and the last super admin keeps the role", async () => {
    const s = await createSession(db, "u-priya", {}, NOW);
    await people.setRoles(db, ADMIN, "u-priya", ["learner", "ta"]);
    expect((await resolveSessionToken(db, s.token, new Date()))!.permissions.has("doubt.answer")).toBe(true);
    await people.setRoles(db, ADMIN, "u-priya", ["learner"]);
    await expect(people.setRoles(db, ADMIN, "u-priya", [])).rejects.toMatchObject({ code: "bad_roles" });
    await expect(people.setRoles(db, { id: "u-other", permissions: new Set() }, "u-admin", ["learner"])).rejects.toMatchObject({ code: "last_admin" });
    await expect(people.setRoles(db, ADMIN, "u-admin", ["learner"])).rejects.toMatchObject({ code: "self" });
  });

  it("grants, extends and revokes access, each in the audit log", async () => {
    await people.grantEnrolment(db, ADMIN, "u-priya", "c08", 10, NOW);
    await expect(people.grantEnrolment(db, ADMIN, "u-priya", "c08", undefined, NOW)).rejects.toMatchObject({ code: "already" });
    const [e] = await db.select().from(t.enrolments).where(and(eq(t.enrolments.userId, "u-priya"), eq(t.enrolments.courseId, "c08"), eq(t.enrolments.source, "admin")));
    expect(e.expiresAt!.getTime() - NOW.getTime()).toBe(10 * 86400e3);
    await people.extendEnrolment(db, ADMIN, e.id, 30, NOW);
    expect((await db.select().from(t.enrolments).where(eq(t.enrolments.id, e.id)))[0].expiresAt!.getTime() - NOW.getTime()).toBe(40 * 86400e3);
    await expect(people.revokeEnrolment(db, ADMIN, e.id, "no")).rejects.toMatchObject({ code: "reason" });
    await people.revokeEnrolment(db, ADMIN, e.id, "Granted by mistake");
    await expect(people.extendEnrolment(db, ADMIN, e.id, 30, NOW)).rejects.toMatchObject({ code: "revoked" });
    expect(await auditActions()).toEqual(expect.arrayContaining(["enrolment.granted", "enrolment.extended", "enrolment.revoked", "user.blocked", "user.unblocked", "user.roles_changed"]));
    const view = await people.user360(db, "u-priya");
    expect(view.enrolments.find((x) => x.id === e.id)?.status).toBe("revoked");
    expect(view.trail.some((a) => a.action === "enrolment.granted")).toBe(true);
    expect(JSON.stringify(view)).not.toMatch(/password_hash|argon2/);
  });

  it("imports learners from CSV: new people get a link to set a password, existing emails are skipped, bad rows reported", async () => {
    const r = await people.importUsers(db, ADMIN, "name,email,mobile\nAsha Rao,asha.import@example.in,98765 43210\nPriya again,PRIYA@demo.shodhcoach.in,\nNo Email,,", "https://app.test", NOW);
    expect(r).toEqual({ created: 1, skipped: 1, errors: ["Row 4: needs a name and a valid email."] });
    const [u] = await db.select().from(t.users).where(eq(t.users.email, "asha.import@example.in"));
    expect(u).toMatchObject({ mobile: "9876543210", roles: ["learner"], passwordHash: null });
    const mails = await queuedEmails(db, (m) => m.to === "asha.import@example.in");
    expect(mails[0]).toMatchObject({ subject: "Your ShodhCoach account" });
    expect(mails[0].text).toMatch(/https:\/\/app\.test\/reset-password\?token=/);
    await people.sendPasswordReset(db, ADMIN, u.id, "https://app.test", NOW);
    expect(await auditActions()).toEqual(expect.arrayContaining(["user.imported", "user.password_reset_sent"]));
  });
});

describe("catalogue, content and certificates (FR-ADM-07..13)", () => {
  it("categories, stages and bundles are checked, saved, audited and public at once", async () => {
    const cat = await content.saveCategory(db, ADMIN, { name: "Qualitative methods" });
    await content.saveCategory(db, ADMIN, { id: cat, name: "Qualitative research" });
    await expect(content.deleteCategory(db, ADMIN, state.courses[0].categoryId)).rejects.toMatchObject({ code: "in_use" });
    await content.deleteCategory(db, ADMIN, cat);
    await expect(content.saveStage(db, ADMIN, { id: 1, title: "x", summary: "short" })).rejects.toMatchObject({ code: "stage" });
    await content.saveStage(db, ADMIN, { id: 1, title: "Finding your topic", summary: "Choose and refine a researchable topic." });

    const published = state.courses.filter((c) => c.status === "published").slice(0, 2);
    const value = published.reduce((s, c) => s + c.pricePaise, 0);
    const input = { title: "Starter pair", subtitle: "", description: "", type: "journey" as const, courseIds: published.map((c) => c.id), extras: [], pricePaise: value, isLearningPath: false, status: "draft" as const, hue: 100 };
    await expect(content.saveBundle(db, ADMIN, input)).rejects.toMatchObject({ code: "price" });
    await expect(content.saveBundle(db, ADMIN, { ...input, courseIds: [published[0].id], pricePaise: 100 })).rejects.toMatchObject({ code: "courses" });
    const id = await content.saveBundle(db, ADMIN, { ...input, pricePaise: value - 100 });
    expect((await content.listBundles(db)).find((b) => b.id === id)).toMatchObject({ slug: "starter-pair", courseIds: published.map((c) => c.id) });
    const draft = state.courses.find((c) => c.status === "draft");
    if (draft) await expect(content.saveBundle(db, ADMIN, { ...input, id, courseIds: [published[0].id, draft.id], pricePaise: 1, status: "published" })).rejects.toMatchObject({ code: "courses" });
    await expect(content.saveBundle(db, ADMIN, { ...input, title: "Other", slug: "starter-pair", pricePaise: value - 1 })).rejects.toMatchObject({ code: "slug" });
  });

  it("mentor profiles: creating one gives the mentor role; prices cannot be negative", async () => {
    await expect(content.saveMentorProfile(db, ADMIN, "u-priya", { price30Paise: -1 })).rejects.toMatchObject({ code: "price" });
    await content.saveMentorProfile(db, ADMIN, "u-priya", { headline: "Peer mentor" });
    expect((await db.select().from(t.users).where(eq(t.users.id, "u-priya")))[0].roles).toContain("mentor");
    expect((await db.select().from(t.mentors).where(eq(t.mentors.userId, "u-priya")))[0]).toMatchObject({ headline: "Peer mentor", price30Paise: 99900 });
    const desk = await adminData(db, permsOf("content_manager"));
    expect(desk.mentors?.find((m) => m.userId === "u-priya")).toBeTruthy();
    expect(desk.mentorBookings).toBeDefined();
  });

  it("site content, help and testimonials keep their rules; only consented testimonials can be featured", async () => {
    await expect(content.saveSiteContent(db, ADMIN, { menu: [{ label: "Bad", href: "https://evil.test" }] })).rejects.toMatchObject({ code: "menu" });
    await content.saveSiteContent(db, ADMIN, { hero: { title: "Your PhD, guided", subtitle: "From topic to viva, ethically." } });
    expect((await content.siteContent(db)).hero.title).toBe("Your PhD, guided");
    expect((await content.siteContent(db)).faqs.length).toBeGreaterThan(0); // other parts are kept
    const h = await content.saveHelpArticle(db, ADMIN, { category: "Payments", title: "Paying by UPI", body: "Choose UPI in the payment window and approve it in your app." });
    await content.deleteHelpArticle(db, ADMIN, h);
    await expect(content.saveTestimonial(db, ADMIN, { name: "Anu", roleLine: "", quote: "Very helpful course indeed.", featured: true, consent: false })).rejects.toMatchObject({ code: "consent" });
    const tm = await content.saveTestimonial(db, ADMIN, { name: "Anu", roleLine: "PhD, Year 2", quote: "Very helpful course indeed.", featured: false, consent: false });
    expect((await adminData(db, permsOf("content_manager"))).testimonials?.some((x) => x.id === tm)).toBe(true);
    await content.deleteTestimonial(db, ADMIN, tm);
  });

  it("resources: a file is stored with the resource and replaced cleanly; deleting removes the file", async () => {
    const r = { title: "Ethics form", description: "A template for ethics committee applications.", kind: "template" as const, stageId: 2, discipline: "Any", access: "registered" as const, sizeKb: 0, format: "DOCX" };
    await expect(content.saveResource(db, ADMIN, r)).rejects.toMatchObject({ code: "file_required" });
    const id = await content.saveResource(db, ADMIN, r, { name: "ethics.pdf", mime: "application/pdf", data: Buffer.alloc(3000, 1) });
    const [row] = await db.select().from(t.resources).where(eq(t.resources.id, id));
    expect(row).toMatchObject({ sizeKb: 3, format: "PDF" });
    expect(row.fileId).toBeTruthy();
    await content.saveResource(db, ADMIN, { ...r, id }, { name: "ethics-v2.pdf", mime: "application/pdf", data: Buffer.alloc(10, 2) });
    expect(await db.select().from(t.files).where(eq(t.files.id, row.fileId!))).toHaveLength(0);
    await expect(content.saveResource(db, ADMIN, r, { name: "virus.exe", mime: "application/octet-stream", data: Buffer.alloc(10) })).rejects.toMatchObject({ code: "bad_file_type" });
    await content.deleteResource(db, ADMIN, id);
    expect(await db.select().from(t.resources).where(eq(t.resources.id, id))).toHaveLength(0);
  });

  it("certificates: revoke with a reason, reinstate, and decide name corrections", async () => {
    const cert = state.certificates[0];
    await expect(content.revokeCertificate(db, ADMIN, cert.id, "x")).rejects.toMatchObject({ code: "reason" });
    await content.revokeCertificate(db, ADMIN, cert.id, "Issued in error");
    await content.reinstateCertificate(db, ADMIN, cert.id);
    await db.update(t.certificates).set({ nameCorrection: { requestedName: "Priya M. Menon", status: "pending", requestedAt: NOW.toISOString() } }).where(eq(t.certificates.id, cert.id));
    expect((await content.pendingNameChanges(db)).map((x) => x.id)).toContain(cert.id);
    await content.decideNameChange(db, ADMIN, cert.id, true);
    expect((await db.select().from(t.certificates).where(eq(t.certificates.id, cert.id)))[0].recipientName).toBe("Priya M. Menon");
    await expect(content.decideNameChange(db, ADMIN, cert.id, true)).rejects.toMatchObject({ code: "not_pending" });
  });
});

describe("coupons, plans, templates, leads, roles and settings (FR-ADM-15..29)", () => {
  it("coupons: codes are unique and normalised; edits never reset the usage count", async () => {
    const c = { code: " diwali25 ", type: "percent" as const, value: 25, startsAt: NOW.toISOString(), endsAt: new Date(NOW.getTime() + 86400e3).toISOString(), firstPurchaseOnly: false, active: true };
    const saved = await platform.saveCoupon(db, ADMIN, c);
    expect(saved.code).toBe("DIWALI25");
    await db.update(t.coupons).set({ used: 7 }).where(eq(t.coupons.id, saved.id));
    expect((await platform.saveCoupon(db, ADMIN, { ...c, id: saved.id, value: 30 })).used).toBe(7);
    await expect(platform.saveCoupon(db, ADMIN, { ...c, value: 101 })).rejects.toMatchObject({ code: "value" });
    await expect(platform.saveCoupon(db, ADMIN, c)).rejects.toMatchObject({ code: "code_taken" });
  });

  it("plans keep the yearly price below twelve months", async () => {
    const p = state.plans[0];
    await expect(platform.savePlan(db, ADMIN, { ...p, annualPaise: p.monthlyPaise * 12 })).rejects.toMatchObject({ code: "annual" });
    await platform.savePlan(db, ADMIN, { ...p, tagline: "Start here" });
  });

  it("emails use the saved template; a switched-off template sends nothing and is logged as skipped", async () => {
    await expect(platform.saveTemplate(db, ADMIN, { key: "support.ticket_received", subject: "Got it {{ticketNo}}", body: "We got {{orderNo}}", channels: ["email"], enabled: true })).rejects.toMatchObject({ code: "template_vars" });
    await platform.saveTemplate(db, ADMIN, { key: "support.ticket_received", subject: "We have your request {{ticketNo}}", body: "Hello {{name}}, we will reply soon.", channels: ["email"], enabled: true });
    await db.delete(t.jobs);
    const { createTicket } = await import("../support/tickets");
    const tk = await createTicket(db, "u-priya", { category: "technical", subject: "Video does not load", message: "The lesson video shows a black screen." });
    await runJobs(db, jobHandlers, providers(), 50);
    expect(email.sent.find((m) => m.to === "priya@demo.shodhcoach.in")).toMatchObject({ subject: `We have your request ${tk.ticketNo}`, text: "Hello Priya Menon, we will reply soon." });

    await platform.saveTemplate(db, ADMIN, { key: "support.ticket_received", subject: "We have your request {{ticketNo}}", body: "Hello {{name}}, we will reply soon.", channels: ["email"], enabled: false });
    const toPriya = () => email.sent.filter((m) => m.to === "priya@demo.shodhcoach.in").length;
    const before = toPriya();
    await createTicket(db, "u-priya", { category: "technical", subject: "Video still black", message: "Still a black screen on the lesson." });
    await runJobs(db, jobHandlers, providers(), 50);
    expect(toPriya()).toBe(before);
    expect((await db.select().from(t.emailLog).where(eq(t.emailLog.status, "skipped"))).length).toBeGreaterThan(0);
    // The test send ignores the switch, so an admin can check a template before turning it on.
    await platform.sendTestTemplate(db, ADMIN, "support.ticket_received");
    await runJobs(db, jobHandlers, providers(), 50);
    expect(email.sent.at(-1)).toMatchObject({ to: "admin@demo.shodhcoach.in", subject: "[Test] We have your request TK-1042" });
    expect((await platform.listTemplates(db)).find((x) => x.key === "support.ticket_received")).toMatchObject({ enabled: false });
    const page = await listPage(db, "deliveries", permsOf("content_manager"), q("/?f.channel=email&q=request"));
    expect(page.rows.some((r) => (r as { status: string }).status === "skipped")).toBe(true);
  });

  it("role permissions apply at once; the super admin role cannot be edited; unknown codes are refused", async () => {
    await expect(platform.saveRolePermissions(db, ADMIN, "super_admin", [])).rejects.toMatchObject({ code: "protected" });
    await expect(platform.saveRolePermissions(db, ADMIN, "ta", ["doubt.answer", "everything"])).rejects.toMatchObject({ code: "bad_permission" });
    await platform.saveRolePermissions(db, ADMIN, "ta", ["doubt.answer"]);
    const s = await createSession(db, "u-ta", {}, NOW);
    expect([...(await resolveSessionToken(db, s.token, new Date()))!.permissions]).toEqual(["doubt.answer"]);
    expect((await platform.rolePermissionTable(db)).ta).toEqual(["doubt.answer"]);
    await platform.saveRolePermissions(db, ADMIN, "ta", ["doubt.answer", "assignment.grade"]);
  });

  it("settings are checked and merged by section; the checkout reads the new tax details", async () => {
    await expect(platform.saveSettings(db, ADMIN, { tax: { ...state.settings.tax, gstin: "bad" } })).rejects.toMatchObject({ code: "gstin" });
    await platform.saveSettings(db, ADMIN, { maintenance: { on: true, message: "Back at 6 pm." } });
    await platform.saveSettings(db, ADMIN, { tax: { ...state.settings.tax, legalName: "ShodhCoach Learning LLP", gstin: "27abcde1234f1z5" } });
    const { siteSettings } = await import("../commerce/state");
    const s = await siteSettings(db);
    expect(s.maintenance.on).toBe(true);
    expect(s.tax).toMatchObject({ legalName: "ShodhCoach Learning LLP", gstin: "27ABCDE1234F1Z5" });
    await platform.saveSettings(db, ADMIN, { maintenance: { on: false, message: "" } });
  });

  it("Google sign-in status comes from the server environment, and saving cannot change it", async () => {
    const { loadEnv } = await import("../env");
    const off = loadEnv({ DATABASE_URL: "pglite://memory" });
    const on = loadEnv({ DATABASE_URL: "pglite://memory", GOOGLE_CLIENT_ID: "123-abc.apps.googleusercontent.com", GOOGLE_CLIENT_SECRET: "secret" });
    await platform.saveSettings(db, ADMIN, { integrations: { ...state.settings.integrations, google: { enabled: true, clientId: "typed-by-hand" } } });
    const integrations = async (env: typeof on) => ((await adminData(db, ADMIN.permissions, env)).settings as SiteSettings).integrations;
    expect((await integrations(off)).google).toEqual({ enabled: false, clientId: "" });
    const shown = await integrations(on);
    expect(shown?.google).toEqual({ enabled: true, clientId: "123-abc.apps.googleusercontent.com" });
    expect(JSON.stringify(shown)).not.toContain("secret");
    const { siteSettings } = await import("../commerce/state");
    expect(JSON.stringify(await siteSettings(db))).not.toContain("typed-by-hand");
  });

  it("leads are updated and every change above is in the audit log", async () => {
    await platform.updateLead(db, ADMIN, state.leads[0].id, { status: "contacted", note: "Called back" });
    expect(await auditActions()).toEqual(expect.arrayContaining([
      "category.saved", "category.deleted", "stage.saved", "bundle.saved", "mentor.created", "content.saved", "help.saved", "help.deleted", "testimonial.saved", "testimonial.deleted",
      "resource.saved", "resource.deleted", "certificate.revoked", "certificate.reinstated", "certificate.name_decision", "coupon.saved", "plan.saved", "template.saved", "role.permissions_changed", "settings.saved", "lead.updated",
    ]));
  });
});

describe("paged lists and the dashboard (FR-ADM-01, 02)", () => {
  it("search, filter, sort and page on the server, with the total", async () => {
    const all = await listPage(db, "users", ADMIN.permissions, q("/?size=5&sort=name&dir=asc"));
    expect(all.rows).toHaveLength(5);
    expect(all.total).toBe((await db.select({ n: sql<number>`count(*)::int` }).from(t.users))[0].n);
    const names = (all.rows as { fullName: string }[]).map((u) => u.fullName.toLowerCase());
    expect(names).toEqual([...names].sort());
    const next = await listPage(db, "users", ADMIN.permissions, q("/?size=5&page=2&sort=name&dir=asc"));
    expect((next.rows as { id: string }[]).some((u) => (all.rows as { id: string }[]).some((x) => x.id === u.id))).toBe(false);
    const priya = await listPage(db, "users", ADMIN.permissions, q("/?q=priya%40demo"));
    expect(priya.rows).toHaveLength(1);
    expect(priya.rows[0]).toMatchObject({ id: "u-priya", activeCourses: expect.any(Number) });
    expect((await listPage(db, "users", ADMIN.permissions, q("/?f.role=finance"))).rows).toHaveLength(1);
    expect((await listPage(db, "users", ADMIN.permissions, q("/?q=%25"))).total).toBe(0); // a % is searched for, not a wildcard
    const orders = await listPage(db, "orders", ADMIN.permissions, q("/?f.status=paid&size=3"));
    expect((orders.rows as { status: string; learnerName: string; items: unknown[] }[]).every((o) => o.status === "paid" && o.learnerName && o.items.length)).toBe(true);
    expect((await listPage(db, "audit", ADMIN.permissions, q("/?q=lead.updated"))).rows[0]).toMatchObject({ action: "lead.updated", actorName: "Super Admin" });
  });

  it("CSV exports every match and keeps spreadsheet formulas inert", async () => {
    const csv = await listCsv(db, "leads", ADMIN.permissions, q("/"));
    expect(csv.split("\r\n")[0]).toBe("Date,Type,Name,Email,Institution,Message,Status,Note");
    expect(csv.split("\r\n")).toHaveLength((await db.select().from(t.leads)).length + 1);
    expect(csvText([["=HYPERLINK(\"x\")", "-2", 5, "a,b"]])).toBe(`"'=HYPERLINK(""x"")",'-2,5,"a,b"`);
  });

  it("the dashboard shows each person only the figures they may see", async () => {
    const all = await overview(db, ADMIN.permissions);
    expect(all.metrics).toMatchObject({ learners: expect.any(Number), revenue: expect.any(Number), refunds: expect.any(Number), tickets: expect.any(Number) });
    expect(all.recent.length).toBeGreaterThan(0);
    const cm = await overview(db, permsOf("content_manager"));
    expect(cm.metrics.revenue).toBeUndefined();
    expect(cm.metrics.review).toEqual(expect.any(Number));
    expect(cm.recent).toEqual([]);
    expect((await adminData(db, permsOf("finance"))).rolePermissions).toBeUndefined();
    expect((await adminData(db, permsOf("finance"))).coupons?.length).toBeGreaterThan(0);
  });
});
