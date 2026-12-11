import { z } from "zod";

import { ROLES } from "~/lib/adminRules";
import { AppError } from "~/lib/errors";
import { json, route, type Ctx } from "../api";
import { deliverQueued } from "../auth/handlers";
import { loadEnv } from "../env";
import { readAttachmentForm } from "../uploads";
import * as content from "./content";
import { listCsv, listPage, parseListQuery } from "./lists";
import { adminData, overview } from "./overview";
import * as people from "./people";
import * as platform from "./platform";
import { reportCsv, runReport } from "./reports";

const id = z.string().regex(/^[\w-]{1,80}$/);
const text = (max: number) => z.string().max(max);
const role = z.enum(ROLES as [string, ...string[]]);
const actor = (c: Ctx<unknown>) => ({ id: c.user!.id, permissions: c.user!.permissions });
const ok = { ok: true };
const appUrl = () => loadEnv().APP_URL;
/** Every permission that opens part of the admin area. */
const STAFF = ["user.view", "user.manage", "enrolment.manage", "order.view", "order.manage", "coupon.manage", "report.view", "role.manage", "settings.manage", "audit.view", "support.manage", "course.manage", "bundle.manage", "session.manage", "content.manage", "lead.view"];

const bundle = z.object({
  id: id.optional(), slug: text(80).optional(), title: text(200), subtitle: text(300), description: text(10_000), type: z.enum(["stage", "tool", "journey"]), stageId: z.number().int().min(0).max(20).optional(),
  courseIds: z.array(id).max(30), extras: z.array(text(200)).max(20), pricePaise: z.number().int().min(0).max(100_000_000), isLearningPath: z.boolean(), status: z.enum(["draft", "published", "archived"]), hue: z.number().int().min(0).max(360),
});
const mentor = z.object({ headline: text(200), bio: text(5000), expertise: z.array(text(80)).max(30), tools: z.array(text(80)).max(30), languages: z.array(text(40)).max(10), price30Paise: z.number().int().min(0).max(10_000_000), price60Paise: z.number().int().min(0).max(10_000_000) }).partial();
const siteContent = z.object({
  hero: z.object({ title: text(200), subtitle: text(500) }), banner: z.object({ enabled: z.boolean(), text: text(300), href: text(300) }),
  homeSections: z.array(z.object({ id: text(40), label: text(80), enabled: z.boolean() })).max(20), menu: z.array(z.object({ label: text(60), href: text(300) })).max(12),
  pages: z.array(z.object({ slug: text(80), title: text(200), updated: text(40), published: z.boolean(), sections: z.array(z.object({ heading: text(200), body: text(20_000) })).max(60) })).max(30),
  faqs: z.array(z.object({ id: text(60), group: text(80), q: text(500), a: text(5000) })).max(200), seo: z.object({ title: text(200), description: text(500) }),
}).partial();
const resource = z.object({
  id: id.optional(), title: text(200), description: text(2000), kind: z.enum(["template", "checklist", "guide", "dataset", "syntax"]), stageId: z.number().int().min(0).max(20), discipline: text(80),
  access: z.enum(["free", "registered", "member", "course"]), courseId: id.optional(), sizeKb: z.number().int().min(0).max(10_000_000), format: text(12),
});
const coupon = z.object({
  id: id.optional(), code: text(40), type: z.enum(["percent", "flat"]), value: z.number().int().min(0).max(100_000_000), maxDiscountPaise: z.number().int().min(0).optional(), minOrderPaise: z.number().int().min(0).optional(),
  startsAt: text(40), endsAt: text(40), usageLimit: z.number().int().optional(), perUserLimit: z.number().int().optional(), firstPurchaseOnly: z.boolean(), active: z.boolean(),
});
const plan = z.object({ id, code: z.enum(["basic", "pro", "premium"]), name: text(60), tagline: text(200), monthlyPaise: z.number().int().min(0), annualPaise: z.number().int().min(0), features: z.array(text(200)).max(20), highlight: z.boolean().optional(), includesAllCourses: z.boolean(), liveAccess: z.boolean(), discountPct: z.number() });
const settings = z.object({
  branding: z.object({ name: text(80), tagline: text(200), supportEmail: text(200), whatsapp: text(20) }),
  tax: z.object({ legalName: text(200), gstin: text(20), stateCode: text(2), sac: text(6), address: text(500), defaultRateBp: z.number().int() }),
  refund: z.object({ windowDays: z.number().int(), maxConsumedPct: z.number().int(), sessionHours: z.number().int(), membershipHours: z.number().int() }),
  integrations: z.object({ razorpay: z.object({ enabled: z.boolean(), mode: z.enum(["test", "live"]), keyId: text(80) }), youtube: z.object({ channelUrl: text(200) }).optional(), email: z.object({ enabled: z.boolean(), provider: text(80) }), google: z.object({ enabled: z.boolean(), clientId: text(200) }).optional() }),
  maintenance: z.object({ on: z.boolean(), message: text(500) }),
  certificate: z.object({ signatory: text(120), signatoryTitle: text(120), minCompletionPct: z.number().int() }),
}).partial();

/** A query string date (yyyy-mm-dd), or a 422. */
const dateParam = (v: string | null) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : "");

export const adminHandlers = {
  overview: route({ permission: STAFF }, async (c) => overview(c.db, c.user!.permissions)),
  data: route({ permission: STAFF }, async (c) => adminData(c.db, c.user!.permissions)),

  /** `GET /api/admin/lists/[kind]?q=&sort=&dir=&page=&size=&f.<filter>=` and `&format=csv` for every matching row. */
  list: route({ auth: true }, async (c) => {
    const url = new URL(c.req.url);
    const q = parseListQuery(url);
    if (url.searchParams.get("format") !== "csv") return listPage(c.db, c.params.kind, c.user!.permissions, q);
    const body = await listCsv(c.db, c.params.kind, c.user!.permissions, q);
    return new Response(`\uFEFF${body}`, { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="${c.params.kind}.csv"`, "cache-control": "no-store" } });
  }),
  report: route({ permission: ["report.view"] }, async (c) => {
    const url = new URL(c.req.url);
    const range = { from: dateParam(url.searchParams.get("from")), to: dateParam(url.searchParams.get("to")) };
    const r = await runReport(c.db, c.params.kind, range);
    if (url.searchParams.get("format") !== "csv") return r;
    return new Response(`\uFEFF${reportCsv(r)}`, { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="${c.params.kind}-${range.from}-to-${range.to}.csv"`, "cache-control": "no-store" } });
  }),

  // ---- Users and enrolments ----
  user: route({ permission: ["user.view"] }, async (c) => people.user360(c.db, c.params.id)),
  block: route({ permission: ["user.manage"], body: z.object({ blocked: z.boolean() }) }, async (c) => { await people.setBlocked(c.db, actor(c), c.params.id, c.body.blocked); return ok; }),
  roles: route({ permission: ["role.manage"], body: z.object({ roles: z.array(role).max(8) }) }, async (c) => { await people.setRoles(c.db, actor(c), c.params.id, c.body.roles as never); return ok; }),
  passwordReset: route({ permission: ["user.manage"] }, async (c) => { await people.sendPasswordReset(c.db, actor(c), c.params.id, appUrl()); await deliverQueued(c); return ok; }),
  importUsers: route({ permission: ["user.manage"], body: z.object({ csv: text(900_000) }) }, async (c) => { const r = await people.importUsers(c.db, actor(c), c.body.csv, appUrl()); await deliverQueued(c); return r; }),
  enrol: route({ permission: ["enrolment.manage"], body: z.object({ courseId: id, days: z.number().int().optional() }) }, async (c) => { await people.grantEnrolment(c.db, actor(c), c.params.id, c.body.courseId, c.body.days); return ok; }),
  extend: route({ permission: ["enrolment.manage"], body: z.object({ days: z.number().int() }) }, async (c) => { await people.extendEnrolment(c.db, actor(c), c.params.id, c.body.days); return ok; }),
  revoke: route({ permission: ["enrolment.manage"], body: z.object({ reason: text(500) }) }, async (c) => { await people.revokeEnrolment(c.db, actor(c), c.params.id, c.body.reason); return ok; }),

  // ---- Catalogue ----
  saveCategory: route({ permission: ["course.manage"], body: z.object({ id: id.optional(), name: text(80) }) }, async (c) => ({ id: await content.saveCategory(c.db, actor(c), c.body) })),
  deleteCategory: route({ permission: ["course.manage"] }, async (c) => { await content.deleteCategory(c.db, actor(c), c.params.id); return ok; }),
  saveStage: route({ permission: ["course.manage"], body: z.object({ title: text(120), summary: text(1000) }) }, async (c) => {
    const stage = Number(c.params.id);
    if (!Number.isInteger(stage)) throw new AppError("not_found", "Stage not found.", 404);
    await content.saveStage(c.db, actor(c), { id: stage, ...c.body });
    return ok;
  }),
  saveBundle: route({ permission: ["bundle.manage"], body: bundle }, async (c) => ({ id: await content.saveBundle(c.db, actor(c), c.body) })),
  saveMentor: route({ permission: ["session.manage"], body: mentor }, async (c) => { await content.saveMentorProfile(c.db, actor(c), c.params.id, c.body); return ok; }),

  // ---- Site content ----
  saveContent: route({ permission: ["content.manage"], body: siteContent }, async (c) => { await content.saveSiteContent(c.db, actor(c), c.body); return ok; }),
  saveHelp: route({ permission: ["content.manage"], body: z.object({ id: id.optional(), slug: text(80).optional(), category: text(60), title: text(200), body: text(20_000) }) }, async (c) => ({ id: await content.saveHelpArticle(c.db, actor(c), c.body) })),
  deleteHelp: route({ permission: ["content.manage"] }, async (c) => { await content.deleteHelpArticle(c.db, actor(c), c.params.id); return ok; }),
  saveTestimonial: route({ permission: ["content.manage"], body: z.object({ id: id.optional(), name: text(120), roleLine: text(200), quote: text(2000), courseId: id.optional(), featured: z.boolean(), consent: z.boolean() }) }, async (c) => ({ id: await content.saveTestimonial(c.db, actor(c), c.body) })),
  deleteTestimonial: route({ permission: ["content.manage"] }, async (c) => { await content.deleteTestimonial(c.db, actor(c), c.params.id); return ok; }),
  /** A form with the resource as JSON in `data` and, optionally, one file in `files`. */
  saveResource: route({ permission: ["content.manage"] }, async (c) => {
    const { body, files } = await readAttachmentForm(c.req, resource);
    if (files.length > 1) throw new AppError("one_file", "Attach one file.", 422);
    return { id: await content.saveResource(c.db, actor(c), body, files[0]) };
  }),
  deleteResource: route({ permission: ["content.manage"] }, async (c) => { await content.deleteResource(c.db, actor(c), c.params.id); return ok; }),

  // ---- Certificates ----
  revokeCertificate: route({ permission: ["course.manage"], body: z.object({ reason: text(500) }) }, async (c) => { await content.revokeCertificate(c.db, actor(c), c.params.id, c.body.reason); return ok; }),
  reinstateCertificate: route({ permission: ["course.manage"] }, async (c) => { await content.reinstateCertificate(c.db, actor(c), c.params.id); return ok; }),
  nameDecision: route({ permission: ["course.manage"], body: z.object({ approve: z.boolean() }) }, async (c) => { await content.decideNameChange(c.db, actor(c), c.params.id, c.body.approve); return ok; }),

  // ---- Commerce settings, templates, leads, roles, settings ----
  saveCoupon: route({ permission: ["coupon.manage"], body: coupon }, async (c) => ({ coupon: await platform.saveCoupon(c.db, actor(c), c.body) })),
  savePlan: route({ permission: ["order.manage"], body: plan }, async (c) => { if (c.body.id !== c.params.id) throw new AppError("invalid_input", "Plan mismatch.", 422); await platform.savePlan(c.db, actor(c), c.body); return ok; }),
  saveTemplate: route({ permission: ["content.manage"], body: z.object({ subject: text(300), body: text(5000), channels: z.array(z.enum(["email", "whatsapp", "sms", "in_app"])).max(4), enabled: z.boolean() }) }, async (c) => { await platform.saveTemplate(c.db, actor(c), { key: c.params.key, ...c.body }); return ok; }),
  testTemplate: route({ permission: ["content.manage"] }, async (c) => { await platform.sendTestTemplate(c.db, actor(c), c.params.key); await deliverQueued(c); return ok; }),
  updateLead: route({ permission: ["lead.view"], body: z.object({ status: z.enum(["new", "contacted", "closed"]), note: text(2000).optional() }) }, async (c) => { await platform.updateLead(c.db, actor(c), c.params.id, c.body); return ok; }),
  saveRole: route({ permission: ["role.manage"], body: z.object({ permissions: z.array(text(60)).max(100) }) }, async (c) => {
    if (!(ROLES as string[]).includes(c.params.role)) throw new AppError("not_found", "Unknown role.", 404);
    await platform.saveRolePermissions(c.db, actor(c), c.params.role as never, c.body.permissions);
    return ok;
  }),
  /** The certificate section can also be saved by people who manage courses (the certificates screen); the rest needs settings.manage. */
  saveSettings: route({ permission: ["settings.manage", "course.manage"], body: settings }, async (c) => {
    const onlyCertificate = Object.keys(c.body).every((k) => k === "certificate");
    if (!c.user!.permissions.has("settings.manage") && !onlyCertificate) throw new AppError("forbidden", "You don't have permission to do this.", 403);
    await platform.saveSettings(c.db, actor(c), c.body);
    return json(ok);
  }),
};
