import { AppError } from "./errors";
import { GSTIN_PATTERN } from "./pricing";
import type { Bundle, Coupon, HelpArticle, MembershipPlan, NotificationTemplate, PhdStage, ResourceItem, Role, SiteContent, SiteSettings, Testimonial } from "./types";

/*
 * The rules for the admin back office, in one place. The demo services (in the browser) and the backend both call these,
 * so a change that is valid in one is valid in the other and the messages are identical.
 */

export const ROLES: Role[] = ["learner", "instructor", "mentor", "ta", "support", "content_manager", "finance", "super_admin"];
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export { slugify } from "./studio";

export function checkRoles(roles: string[], opts: { self: boolean }) {
  if (roles.length === 0 || roles.some((r) => !ROLES.includes(r as Role))) throw new AppError("bad_roles", "Choose at least one valid role.", 422);
  if (opts.self && !roles.includes("super_admin")) throw new AppError("self", "You can't remove your own super admin role.", 422);
}

export function checkBlock(target: { id: string; roles: string[] }, actorId: string) {
  if (target.id === actorId) throw new AppError("self", "You can't block your own account.", 422);
  if (target.roles.includes("super_admin")) throw new AppError("protected", "A super admin account can't be blocked.", 422);
}

export function checkExtendDays(days: number) {
  if (!Number.isInteger(days) || days < 1 || days > 3650) throw new AppError("days", "Enter a whole number of days between 1 and 3650.", 422);
}

export function checkReason(reason: string) {
  if (reason.trim().length < 5) throw new AppError("reason", "Give a reason of at least 5 characters.", 422);
}

/** One row of a learner import: `name,email,mobile`. Returns the cleaned row, or an error message for that row. */
export function parseImportRow(r: string[], idx: { name: number; email: number; mobile: number }): { name: string; email: string; mobile?: string } | string {
  const name = (r[idx.name] ?? "").trim();
  const email = (r[idx.email] ?? "").trim().toLowerCase();
  const mobile = (r[idx.mobile] ?? "").replace(/\D/g, "").slice(-10);
  if (!name || !EMAIL.test(email)) return "needs a name and a valid email.";
  return { name: name.slice(0, 120), email, mobile: mobile.length === 10 ? mobile : undefined };
}

/** Finds the columns of an import file. A header row is optional; without one the order is name, email, mobile. */
export function importColumns(rows: string[][]) {
  const head = rows[0]?.map((c) => c.trim().toLowerCase()) ?? [];
  const col = (name: string, fallback: number) => (head.includes(name) ? head.indexOf(name) : fallback);
  return { start: head.includes("email") ? 1 : 0, idx: { name: col("name", 0), email: col("email", 1), mobile: col("mobile", 2) } };
}

export const MAX_IMPORT_ROWS = 2000;

export function checkCategoryName(name: string) {
  if (name.trim().length < 2) throw new AppError("name", "Give the category a name.", 422);
}

export function checkStage(stage: Pick<PhdStage, "title" | "summary">) {
  if (stage.title.trim().length < 2 || stage.summary.trim().length < 10) throw new AppError("stage", "A stage needs a title and a summary of at least 10 characters.", 422);
}

/** `valuePaise` is what the bundle's courses cost one by one. */
export function checkBundle(b: Pick<Bundle, "title" | "courseIds" | "pricePaise">, valuePaise: number) {
  if (b.title.trim().length < 3) throw new AppError("title", "Give the bundle a title.", 422);
  if (b.courseIds.length < 2) throw new AppError("courses", "A bundle needs at least two courses.", 422);
  if (!Number.isInteger(b.pricePaise) || b.pricePaise <= 0) throw new AppError("price", "Set a price above zero.", 422);
  if (b.pricePaise >= valuePaise) throw new AppError("price", "A bundle should cost less than buying its courses one by one.", 422);
}

export function checkMentorPrices(p: { price30Paise?: number; price60Paise?: number }) {
  if ((p.price30Paise ?? 0) < 0 || (p.price60Paise ?? 0) < 0) throw new AppError("price", "Prices can't be negative.", 422);
}

export function checkSiteContent(patch: Partial<SiteContent>) {
  if (patch.hero && (patch.hero.title.trim().length < 5 || patch.hero.subtitle.trim().length < 10)) throw new AppError("hero", "The headline needs 5 characters and the sub-headline 10.", 422);
  if (patch.banner?.enabled && patch.banner.text.trim().length < 3) throw new AppError("banner", "Write the banner text.", 422);
  if (patch.banner?.href && !patch.banner.href.startsWith("/")) throw new AppError("banner", "The banner link must start with /.", 422);
  if (patch.menu && patch.menu.some((m) => !m.label.trim() || !m.href.startsWith("/"))) throw new AppError("menu", "Every menu item needs a label and a link starting with /.", 422);
  if (patch.faqs && patch.faqs.some((f) => !f.q.trim() || !f.a.trim())) throw new AppError("faq", "Every question needs an answer.", 422);
  if (patch.seo && patch.seo.description.length > 160) throw new AppError("seo", "Keep the description under 160 characters.", 422);
}

export function checkHelpArticle(a: Pick<HelpArticle, "title" | "body">) {
  if (a.title.trim().length < 5 || a.body.trim().length < 20) throw new AppError("article", "An article needs a title and a body of at least 20 characters.", 422);
}

export function checkTestimonial(t: Pick<Testimonial, "name" | "quote" | "featured" | "consent">) {
  if (t.name.trim().length < 2 || t.quote.trim().length < 10) throw new AppError("testimonial", "A testimonial needs a name and a quote of at least 10 characters.", 422);
  if (t.featured && !t.consent) throw new AppError("consent", "Only testimonials with the person's consent can be shown on the site.", 422);
}

/** `hasFile` is true when a file is uploaded with it (the size then comes from the file). */
export function checkResource(r: Pick<ResourceItem, "title" | "description" | "access" | "courseId" | "sizeKb">, hasFile = false) {
  if (r.title.trim().length < 3 || r.description.trim().length < 10) throw new AppError("resource", "A resource needs a title and a description of at least 10 characters.", 422);
  if (r.access === "course" && !r.courseId) throw new AppError("course", "Choose the course whose learners can download it.", 422);
  if (!hasFile && r.sizeKb < 1) throw new AppError("size", "Enter the file size in KB.", 422);
}

export function normaliseCouponCode(code: string) {
  return code.trim().toUpperCase();
}

export function checkCoupon(c: Omit<Coupon, "id" | "used">) {
  if (!/^[A-Z0-9]{4,20}$/.test(normaliseCouponCode(c.code))) throw new AppError("code", "The code needs 4 to 20 letters or numbers.", 422);
  if (!(c.value > 0) || (c.type === "percent" && c.value > 100)) throw new AppError("value", c.type === "percent" ? "A percentage must be between 1 and 100." : "A flat discount must be above zero.", 422);
  if (!Number.isInteger(c.value)) throw new AppError("value", "Use a whole number.", 422);
  if (Number.isNaN(new Date(c.startsAt).getTime()) || Number.isNaN(new Date(c.endsAt).getTime())) throw new AppError("dates", "Enter a start and an end date.", 422);
  if (new Date(c.endsAt) <= new Date(c.startsAt)) throw new AppError("dates", "The end date must be after the start date.", 422);
  if (c.usageLimit !== undefined && c.usageLimit < 1) throw new AppError("limit", "A usage limit must be at least 1.", 422);
  if (c.perUserLimit !== undefined && c.perUserLimit < 1) throw new AppError("limit", "A limit per learner must be at least 1.", 422);
}

export function checkPlan(p: Pick<MembershipPlan, "name" | "monthlyPaise" | "annualPaise" | "discountPct">) {
  if (p.name.trim().length < 2 || p.monthlyPaise <= 0 || p.annualPaise <= 0) throw new AppError("plan", "A plan needs a name and prices above zero.", 422);
  if (p.annualPaise >= p.monthlyPaise * 12) throw new AppError("annual", "The yearly price should be lower than twelve monthly payments.", 422);
  if (p.discountPct < 0 || p.discountPct > 50) throw new AppError("discount", "The discount must be between 0 and 50%.", 422);
}

/** Variables a template may use that are not in its key's own list: these are filled in for every message. */
export const COMMON_TEMPLATE_VARS = ["site", "name"];

/** `allowed` is the list of variables the template's key fills in (see `src/lib/templates.ts`). */
export function checkTemplate(t: Pick<NotificationTemplate, "subject" | "body" | "enabled" | "channels">, allowed?: string[]) {
  if (t.subject.trim().length < 3 || t.body.trim().length < 10) throw new AppError("template", "A template needs a subject and a body of at least 10 characters.", 422);
  if (t.enabled && t.channels.length === 0) throw new AppError("channels", "Choose at least one channel, or switch the template off.", 422);
  if (allowed) {
    const ok = new Set([...COMMON_TEMPLATE_VARS, ...allowed]);
    const unknown = [...`${t.subject} ${t.body}`.matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1]).filter((v) => !ok.has(v));
    if (unknown.length) throw new AppError("template_vars", `This message can't fill in {{${unknown[0]}}}. It can use: ${[...ok].map((v) => `{{${v}}}`).join(", ")}.`, 422);
  }
}

export function checkRolePermissions(role: Role, permissions: string[], all: string[]) {
  if (role === "super_admin") throw new AppError("protected", "The super admin role always has every permission.", 422);
  if (!ROLES.includes(role)) throw new AppError("bad_role", "Unknown role.", 422);
  if (permissions.some((p) => !all.includes(p))) throw new AppError("bad_permission", "Unknown permission.", 422);
}

export function checkSettings(patch: Partial<SiteSettings>) {
  if (patch.tax) {
    // Empty means not registered for GST: no GST is charged and receipts are bills of supply.
    if (patch.tax.gstin.trim() && !GSTIN_PATTERN.test(patch.tax.gstin.trim().toUpperCase())) throw new AppError("gstin", "That GSTIN doesn't look right. It has 15 characters, for example 27AAAAA0000A1Z5.", 422);
    if (!/^\d{2}$/.test(patch.tax.stateCode)) throw new AppError("state", "The state code is two digits, such as 27.", 422);
    if (!/^\d{6}$/.test(patch.tax.sac)) throw new AppError("sac", "The SAC code has six digits.", 422);
    if (!Number.isInteger(patch.tax.defaultRateBp) || patch.tax.defaultRateBp < 0 || patch.tax.defaultRateBp > 2800) throw new AppError("rate", "The GST rate must be between 0% and 28%.", 422);
  }
  if (patch.refund && [patch.refund.windowDays, patch.refund.maxConsumedPct, patch.refund.sessionHours, patch.refund.membershipHours].some((n) => !Number.isFinite(n) || n < 0) || (patch.refund && patch.refund.maxConsumedPct > 100)) throw new AppError("refund", "Check the refund numbers.", 422);
  if (patch.certificate && (!Number.isFinite(patch.certificate.minCompletionPct) || patch.certificate.minCompletionPct < 1 || patch.certificate.minCompletionPct > 100)) throw new AppError("cert", "The completion needed for a certificate is between 1% and 100%.", 422);
  if (patch.branding && !EMAIL.test(patch.branding.supportEmail)) throw new AppError("email", "Enter a valid support email.", 422);
}
