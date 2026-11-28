import { api, loadAdminCommerce, loadStaffDoubts, loadSupportDesk } from "../api/client";
import { API_MODE } from "../api/mode";
import { ALL_PERMISSIONS, can } from "../permissions";
import { GSTIN_PATTERN, quote } from "../pricing";
import { mutate, store } from "../store";
import { parseCsv } from "../studio";
import type { AppState, Bundle, Category, Coupon, HelpArticle, Lead, Mentor, MembershipPlan, NotificationTemplate, PhdStage, ResourceItem, Role, SiteContent, SiteSettings, Testimonial, User } from "../types";
import { AppError, delay, nowIso, uid } from "./base";
import { decideRefund } from "./refunds";
import { activateSubscription } from "./membership";
import { markPaid, nextOrderNo } from "./orders";
import { staffReplyDoubt } from "./doubts";
import { staffReplyTicket } from "./tickets";

const ROLES: Role[] = ["learner", "instructor", "mentor", "ta", "support", "content_manager", "finance", "super_admin"];

/** The signed-in staff member, who must hold one of the permissions. */
function staff(permission: string | string[]): User {
  const s = store.getState();
  const user = s.users.find((u) => u.id === s.sessionUserId);
  if (!user) throw new AppError("unauthenticated", "Log in to continue.", 401);
  const need = Array.isArray(permission) ? permission : [permission];
  if (!need.some((p) => can(user, p))) throw new AppError("forbidden", "You don't have permission to do this.", 403);
  return user;
}

function audit(d: AppState, actor: User, action: string, entity: string, detail: string) {
  d.audit.unshift({ id: uid("a"), actorId: actor.id, action, entity, detail, createdAt: nowIso() });
}

const mail = (d: AppState, to: string, subject: string, body: string, link?: string) => d.mailbox.unshift({ id: uid("m"), to, subject, body, link, createdAt: nowIso() });
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");

// ---- Users (FR-ADM-02..04) ----

export async function setUserBlocked(userId: string, blocked: boolean): Promise<void> {
  await delay(150);
  const me = staff("user.manage");
  const u = store.getState().users.find((x) => x.id === userId);
  if (!u) throw new AppError("not_found", "User not found.", 404);
  if (u.id === me.id) throw new AppError("self", "You can't block your own account.", 422);
  if (u.roles.includes("super_admin")) throw new AppError("protected", "A super admin account can't be blocked.", 422);
  mutate((d) => {
    const x = d.users.find((y) => y.id === userId)!;
    x.status = blocked ? "blocked" : "active";
    audit(d, me, blocked ? "user.blocked" : "user.unblocked", `User ${u.email}`, blocked ? "Account blocked" : "Account reactivated");
    if (blocked && d.sessionUserId === userId) d.sessionUserId = null;
  });
}

export async function setUserRoles(userId: string, roles: Role[]): Promise<void> {
  await delay(150);
  const me = staff("role.manage");
  const u = store.getState().users.find((x) => x.id === userId);
  if (!u) throw new AppError("not_found", "User not found.", 404);
  if (roles.length === 0 || roles.some((r) => !ROLES.includes(r))) throw new AppError("bad_roles", "Choose at least one valid role.", 422);
  if (u.id === me.id && !roles.includes("super_admin")) throw new AppError("self", "You can't remove your own super admin role.", 422);
  mutate((d) => {
    d.users.find((x) => x.id === userId)!.roles = roles;
    audit(d, me, "user.roles_changed", `User ${u.email}`, `Roles: ${roles.join(", ")}`);
  });
}

export async function adminEnrol(userId: string, courseId: string, days?: number): Promise<void> {
  await delay(150);
  const me = staff("enrolment.manage");
  const s = store.getState();
  const u = s.users.find((x) => x.id === userId);
  const c = s.courses.find((x) => x.id === courseId);
  if (!u || !c) throw new AppError("not_found", "User or course not found.", 404);
  if (s.enrolments.some((e) => e.userId === userId && e.courseId === courseId && e.status === "active" && (!e.expiresAt || new Date(e.expiresAt) > new Date()))) throw new AppError("already", "This learner already has access to the course.", 409);
  const length = days ?? c.accessDays;
  mutate((d) => {
    d.enrolments.push({ id: uid("e"), userId, courseId, source: "admin", startsAt: nowIso(), expiresAt: length ? new Date(Date.now() + length * 86400e3).toISOString() : null, status: "active" });
    d.notifications.unshift({ id: uid("n"), userId, category: "learning", title: "You were enrolled in a course", body: c.title, href: `/learn/${c.slug}`, createdAt: nowIso(), read: false });
    audit(d, me, "enrolment.granted", `User ${u.email}`, `Enrolled in ${c.title}${length ? ` for ${length} days` : " (lifetime)"}`);
  });
}

export async function adminExtend(enrolmentId: string, days: number): Promise<void> {
  await delay(150);
  const me = staff("enrolment.manage");
  if (!Number.isInteger(days) || days < 1 || days > 3650) throw new AppError("days", "Enter a whole number of days between 1 and 3650.", 422);
  mutate((d) => {
    const e = d.enrolments.find((x) => x.id === enrolmentId);
    if (!e) return;
    const base = e.expiresAt && new Date(e.expiresAt) > new Date() ? new Date(e.expiresAt).getTime() : Date.now();
    e.expiresAt = new Date(base + days * 86400e3).toISOString();
    e.status = "active";
    audit(d, me, "enrolment.extended", `Enrolment ${e.id}`, `Extended by ${days} days`);
  });
}

export async function adminRevoke(enrolmentId: string, reason: string): Promise<void> {
  await delay(150);
  const me = staff("enrolment.manage");
  if (reason.trim().length < 5) throw new AppError("reason", "Give a reason of at least 5 characters.", 422);
  mutate((d) => {
    const e = d.enrolments.find((x) => x.id === enrolmentId);
    if (!e) return;
    e.status = "revoked";
    audit(d, me, "enrolment.revoked", `Enrolment ${e.id}`, reason.trim());
  });
}

export async function sendPasswordReset(userId: string): Promise<void> {
  await delay(150);
  const me = staff("user.manage");
  mutate((d) => {
    const u = d.users.find((x) => x.id === userId);
    if (!u) return;
    const token = uid("reset");
    d.tokens.push({ token, userId, kind: "reset_password", expiresAt: new Date(Date.now() + 3600e3).toISOString() });
    mail(d, u.email, "Reset your ShodhCoach password", "An administrator sent you a password reset link. It works for 1 hour.", `/reset-password?token=${token}`);
    audit(d, me, "user.password_reset_sent", `User ${u.email}`, "Reset link emailed");
  });
}

/** Bulk-create learners from CSV: `name,email,mobile` (FR-ADM-04). Existing emails are skipped. */
export async function importUsersCsv(text: string): Promise<{ created: number; skipped: number; errors: string[] }> {
  await delay(300);
  const me = staff("user.manage");
  const rows = parseCsv(text);
  const head = rows[0]?.map((c) => c.trim().toLowerCase()) ?? [];
  const start = head.includes("email") ? 1 : 0;
  const col = (name: string, fallback: number) => (head.includes(name) ? head.indexOf(name) : fallback);
  const [iName, iEmail, iMobile] = [col("name", 0), col("email", 1), col("mobile", 2)];
  const errors: string[] = [];
  let created = 0;
  let skipped = 0;
  mutate((d) => {
    rows.slice(start).forEach((r, i) => {
      const name = (r[iName] ?? "").trim();
      const email = (r[iEmail] ?? "").trim().toLowerCase();
      const mobile = (r[iMobile] ?? "").replace(/\D/g, "").slice(-10);
      if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return void errors.push(`Row ${i + start + 1}: needs a name and a valid email.`);
      if (d.users.some((u) => u.email.toLowerCase() === email)) return void skipped++;
      const id = uid("u");
      d.users.push({ id, email, password: "", fullName: name, mobile: mobile.length === 10 ? mobile : undefined, roles: ["learner"], status: "active", emailVerified: false, onboarded: false, policiesAccepted: false, marketingOptIn: false, createdAt: nowIso(), notifPrefs: structuredClone(d.users[0].notifPrefs) });
      const token = uid("reset");
      d.tokens.push({ token, userId: id, kind: "reset_password", expiresAt: new Date(Date.now() + 7 * 86400e3).toISOString() });
      mail(d, email, "Your ShodhCoach account", `Hi ${name}, an account was created for you. Choose a password to start.`, `/reset-password?token=${token}`);
      created++;
    });
    audit(d, me, "user.imported", "Users", `${created} created, ${skipped} skipped, ${errors.length} errors`);
  });
  return { created, skipped, errors };
}

// ---- Catalogue: categories, stages, bundles (FR-ADM-07..09, FR-BUN-01) ----

export async function saveCategory(c: Category): Promise<void> {
  await delay(120);
  const me = staff("course.manage");
  if (c.name.trim().length < 2) throw new AppError("name", "Give the category a name.", 422);
  mutate((d) => {
    const i = d.categories.findIndex((x) => x.id === c.id);
    const next = { ...c, name: c.name.trim(), slug: c.slug || slug(c.name) };
    if (i >= 0) d.categories[i] = next;
    else d.categories.push({ ...next, id: `cat-${slug(c.name)}-${Math.random().toString(36).slice(2, 4)}`, slug: slug(c.name) });
    audit(d, me, "category.saved", `Category ${next.name}`, i >= 0 ? "Renamed" : "Created");
  });
}

export async function deleteCategory(id: string): Promise<void> {
  await delay(120);
  const me = staff("course.manage");
  const s = store.getState();
  if (s.courses.some((c) => c.categoryId === id)) throw new AppError("in_use", "Courses still use this category. Move them first.", 409);
  mutate((d) => {
    d.categories = d.categories.filter((c) => c.id !== id);
    audit(d, me, "category.deleted", `Category ${id}`, "Deleted");
  });
}

export async function saveStage(stage: PhdStage): Promise<void> {
  await delay(120);
  const me = staff("course.manage");
  if (stage.title.trim().length < 2 || stage.summary.trim().length < 10) throw new AppError("stage", "A stage needs a title and a summary of at least 10 characters.", 422);
  mutate((d) => {
    const s = d.stages.find((x) => x.id === stage.id);
    if (s) Object.assign(s, { title: stage.title.trim(), summary: stage.summary.trim() });
    audit(d, me, "stage.saved", `Stage ${stage.id}`, stage.title);
  });
}

export async function saveBundle(b: Bundle): Promise<string> {
  await delay(200);
  const me = staff("bundle.manage");
  const s = store.getState();
  if (b.title.trim().length < 3) throw new AppError("title", "Give the bundle a title.", 422);
  if (b.courseIds.length < 2) throw new AppError("courses", "A bundle needs at least two courses.", 422);
  if (!Number.isInteger(b.pricePaise) || b.pricePaise <= 0) throw new AppError("price", "Set a price above zero.", 422);
  const value = s.courses.filter((c) => b.courseIds.includes(c.id)).reduce((t, c) => t + c.pricePaise, 0);
  if (b.pricePaise >= value) throw new AppError("price", "A bundle should cost less than buying its courses one by one.", 422);
  const id = b.id || `b${String(s.bundles.length + 1).padStart(2, "0")}-${Math.random().toString(36).slice(2, 4)}`;
  const sl = b.slug || slug(b.title);
  if (s.bundles.some((x) => x.slug === sl && x.id !== id)) throw new AppError("slug", "That web address is used by another bundle.", 409);
  mutate((d) => {
    const next = { ...b, id, slug: sl, title: b.title.trim() };
    const i = d.bundles.findIndex((x) => x.id === id);
    if (i >= 0) d.bundles[i] = next;
    else d.bundles.push(next);
    audit(d, me, "bundle.saved", `Bundle ${next.title}`, `${next.courseIds.length} courses, status ${next.status}`);
  });
  return id;
}

// ---- Mentors (FR-ADM-10) ----

export async function saveMentorProfile(userId: string, patch: Partial<Pick<Mentor, "headline" | "bio" | "expertise" | "tools" | "languages" | "price30Paise" | "price60Paise">>): Promise<void> {
  await delay(150);
  const me = staff("session.manage");
  const s = store.getState();
  const exists = s.mentors.some((m) => m.userId === userId);
  const u = s.users.find((x) => x.id === userId);
  if (!u) throw new AppError("not_found", "User not found.", 404);
  if ((patch.price30Paise ?? 0) < 0 || (patch.price60Paise ?? 0) < 0) throw new AppError("price", "Prices can't be negative.", 422);
  mutate((d) => {
    if (!exists) {
      d.mentors.push({ userId, headline: "", bio: "", expertise: [], tools: [], languages: ["English"], price30Paise: 99900, price60Paise: 179900, rating: 0, ratingCount: 0, weekly: [], bufferMin: 15, maxPerDay: 4 });
      if (!u.roles.includes("mentor")) d.users.find((x) => x.id === userId)!.roles.push("mentor");
    }
    Object.assign(d.mentors.find((m) => m.userId === userId)!, patch);
    audit(d, me, exists ? "mentor.updated" : "mentor.created", `User ${u.email}`, "Mentor profile saved");
  });
}

// ---- Site content (FR-ADM-11, FR-REV-06) ----

export async function saveSiteContent(patch: Partial<SiteContent>): Promise<void> {
  await delay(150);
  const me = staff("content.manage");
  if (patch.hero && (patch.hero.title.trim().length < 5 || patch.hero.subtitle.trim().length < 10)) throw new AppError("hero", "The headline needs 5 characters and the sub-headline 10.", 422);
  if (patch.banner?.enabled && (patch.banner.text.trim().length < 3)) throw new AppError("banner", "Write the banner text.", 422);
  if (patch.menu && patch.menu.some((m) => !m.label.trim() || !m.href.startsWith("/"))) throw new AppError("menu", "Every menu item needs a label and a link starting with /.", 422);
  if (patch.faqs && patch.faqs.some((f) => !f.q.trim() || !f.a.trim())) throw new AppError("faq", "Every question needs an answer.", 422);
  if (patch.seo && patch.seo.description.length > 160) throw new AppError("seo", "Keep the description under 160 characters.", 422);
  mutate((d) => {
    Object.assign(d.siteContent, patch);
    audit(d, me, "content.saved", "Site content", Object.keys(patch).join(", "));
  });
}

export async function saveHelpArticle(a: Omit<HelpArticle, "id" | "helpful"> & { id?: string }): Promise<void> {
  await delay(150);
  const me = staff("content.manage");
  if (a.title.trim().length < 5 || a.body.trim().length < 20) throw new AppError("article", "An article needs a title and a body of at least 20 characters.", 422);
  mutate((d) => {
    const i = d.helpArticles.findIndex((x) => x.id === a.id);
    if (i >= 0) d.helpArticles[i] = { ...d.helpArticles[i], ...a, id: a.id! };
    else d.helpArticles.push({ ...a, id: uid("h"), slug: a.slug || slug(a.title), helpful: 0 });
    audit(d, me, "help.saved", `Help ${a.title}`, "Saved");
  });
}

export async function deleteHelpArticle(id: string): Promise<void> {
  await delay(100);
  const me = staff("content.manage");
  mutate((d) => { d.helpArticles = d.helpArticles.filter((x) => x.id !== id); audit(d, me, "help.deleted", `Help ${id}`, "Deleted"); });
}

export async function saveTestimonial(t: Omit<Testimonial, "id"> & { id?: string }): Promise<void> {
  await delay(150);
  const me = staff("content.manage");
  if (t.name.trim().length < 2 || t.quote.trim().length < 10) throw new AppError("testimonial", "A testimonial needs a name and a quote of at least 10 characters.", 422);
  if (t.featured && !t.consent) throw new AppError("consent", "Only testimonials with the person's consent can be shown on the site.", 422);
  mutate((d) => {
    const i = d.testimonials.findIndex((x) => x.id === t.id);
    if (i >= 0) d.testimonials[i] = { ...t, id: t.id! };
    else d.testimonials.push({ ...t, id: uid("tm") });
    audit(d, me, "testimonial.saved", `Testimonial ${t.name}`, t.featured ? "Featured" : "Not featured");
  });
}

export async function deleteTestimonial(id: string): Promise<void> {
  await delay(100);
  const me = staff("content.manage");
  mutate((d) => { d.testimonials = d.testimonials.filter((x) => x.id !== id); audit(d, me, "testimonial.deleted", `Testimonial ${id}`, "Deleted"); });
}

// ---- Resources and certificates (FR-ADM-12, 13) ----

export async function saveResource(r: Omit<ResourceItem, "id" | "downloads"> & { id?: string }): Promise<void> {
  await delay(150);
  const me = staff("content.manage");
  if (r.title.trim().length < 3 || r.description.trim().length < 10) throw new AppError("resource", "A resource needs a title and a description of at least 10 characters.", 422);
  if (r.access === "course" && !r.courseId) throw new AppError("course", "Choose the course whose learners can download it.", 422);
  if (r.sizeKb < 1) throw new AppError("size", "Enter the file size in KB.", 422);
  mutate((d) => {
    const i = d.resources.findIndex((x) => x.id === r.id);
    if (i >= 0) d.resources[i] = { ...d.resources[i], ...r, id: r.id!, courseId: r.access === "course" ? r.courseId : undefined };
    else d.resources.push({ ...r, id: uid("r"), downloads: 0, courseId: r.access === "course" ? r.courseId : undefined });
    audit(d, me, "resource.saved", `Resource ${r.title}`, "Saved");
  });
}

export async function deleteResource(id: string): Promise<void> {
  await delay(100);
  const me = staff("content.manage");
  mutate((d) => { d.resources = d.resources.filter((x) => x.id !== id); audit(d, me, "resource.deleted", `Resource ${id}`, "Deleted"); });
}

export async function revokeCertificate(id: string, reason: string): Promise<void> {
  await delay(150);
  const me = staff("course.manage");
  if (reason.trim().length < 5) throw new AppError("reason", "Give a reason of at least 5 characters.", 422);
  mutate((d) => {
    const c = d.certificates.find((x) => x.id === id);
    if (!c) return;
    c.status = "revoked";
    c.revokedReason = reason.trim();
    audit(d, me, "certificate.revoked", `Certificate ${c.certificateNo}`, reason.trim());
  });
}

export async function reinstateCertificate(id: string): Promise<void> {
  await delay(100);
  const me = staff("course.manage");
  mutate((d) => {
    const c = d.certificates.find((x) => x.id === id);
    if (!c) return;
    c.status = "valid";
    c.revokedReason = undefined;
    audit(d, me, "certificate.reinstated", `Certificate ${c.certificateNo}`, "Reinstated");
  });
}

export async function decideNameChange(id: string, approve: boolean): Promise<void> {
  await delay(120);
  const me = staff("course.manage");
  mutate((d) => {
    const c = d.certificates.find((x) => x.id === id);
    if (!c?.nameCorrection || c.nameCorrection.status !== "pending") return;
    c.nameCorrection.status = approve ? "approved" : "rejected";
    if (approve) c.recipientName = c.nameCorrection.requestedName;
    audit(d, me, "certificate.name_decision", `Certificate ${c.certificateNo}`, approve ? "Approved" : "Rejected");
  });
}

// ---- Orders, refunds, coupons, memberships (FR-ADM-14..17, FR-PAY-12) ----

export async function resendInvoice(orderId: string): Promise<void> {
  if (API_MODE) return void (await api("POST", `/api/admin/orders/${orderId}/resend-invoice`));
  await delay(150);
  const me = staff("order.manage");
  mutate((d) => {
    const o = d.orders.find((x) => x.id === orderId);
    if (!o?.invoiceNo) return;
    mail(d, o.billing.email, `Invoice ${o.invoiceNo}`, `Your GST invoice for order ${o.orderNo} is attached to your order history.`, `/orders/${o.orderNo}/invoice`);
    audit(d, me, "order.invoice_resent", `Order ${o.orderNo}`, `To ${o.billing.email}`);
  });
}

/** Marks a pending order paid after checking with the gateway (FR-ADM-14 "Reconcile now"). */
export async function reconcileOrder(orderId: string): Promise<void> {
  if (API_MODE) return void (await api("POST", `/api/admin/orders/${orderId}/reconcile`), await loadAdminCommerce());
  await delay(300);
  const me = staff("order.manage");
  const o = store.getState().orders.find((x) => x.id === orderId);
  if (!o) throw new AppError("not_found", "Order not found.", 404);
  if (o.status === "paid") throw new AppError("already_paid", "This order is already paid.", 409);
  if (o.status !== "pending") throw new AppError("bad_state", "Only a pending order can be reconciled.", 409);
  mutate((d) => {
    const order = d.orders.find((x) => x.id === orderId)!;
    const user = d.users.find((u) => u.id === order.userId)!;
    markPaid(d, order, user, order.method ?? "upi");
    audit(d, me, "order.reconciled", `Order ${order.orderNo}`, "Payment confirmed with the gateway and the order fulfilled");
  });
}

/** Records a payment taken outside the site, such as a bank transfer, and gives access (FR-PAY-12). */
export async function recordOfflinePayment(input: { email: string; items: { type: "course" | "bundle"; id: string }[]; amountPaise: number; reference: string }): Promise<string> {
  if (API_MODE) {
    const { order } = await api<{ order: { id: string } }>("POST", "/api/admin/orders/offline", input);
    await loadAdminCommerce();
    return order.id;
  }
  await delay(300);
  const me = staff("order.manage");
  const s = store.getState();
  const user = s.users.find((u) => u.email.toLowerCase() === input.email.trim().toLowerCase());
  if (!user) throw new AppError("no_user", "No learner has this email address.", 404);
  if (input.items.length === 0) throw new AppError("no_items", "Choose a course or bundle.", 422);
  if (!Number.isInteger(input.amountPaise) || input.amountPaise < 0) throw new AppError("amount", "Enter the amount received in rupees.", 422);
  if (input.reference.trim().length < 3) throw new AppError("reference", "Enter the bank reference or receipt number.", 422);
  const q = quote(s, user.id, input.items, undefined, new Date());
  if (q.lines.length === 0) throw new AppError("owned", "The learner already has everything chosen.", 422);
  let id = "";
  mutate((d) => {
    const at = nowIso();
    const total = input.amountPaise;
    const sum = q.subtotalPaise || 1;
    let left = total;
    const items = q.lines.map((l, i) => {
      const share = i === q.lines.length - 1 ? left : Math.round((total * l.unitPaise) / sum);
      left -= share;
      return { type: l.type, id: l.id, title: l.title, unitPaise: l.unitPaise, discountPaise: Math.max(0, l.unitPaise - share), totalPaise: share };
    });
    const last = d.orders.filter((o) => o.userId === user.id).at(-1)?.billing;
    const order = {
      id: uid("o"), orderNo: nextOrderNo(d, at), userId: user.id, items, subtotalPaise: q.subtotalPaise, discountPaise: Math.max(0, q.subtotalPaise - total), totalPaise: total, status: "pending" as const,
      billing: last ?? { name: user.fullName, email: user.email, stateCode: d.settings.tax.stateCode, address: user.profile?.institution ?? "Address not provided" }, createdAt: at, paymentRef: input.reference.trim(),
    };
    id = order.id;
    d.orders.push(order);
    markPaid(d, order, user, "offline");
    order.paymentRef = input.reference.trim();
    audit(d, me, "order.offline_payment", `Order ${order.orderNo}`, `₹${(total / 100).toLocaleString("en-IN")} from ${user.email}, ref ${input.reference.trim()}`);
  });
  return id;
}

export async function adminDecideRefund(refundId: string, approve: boolean, note?: string): Promise<void> {
  if (API_MODE) return decideRefund(refundId, approve, note); // the server checks the permission and writes the audit entry
  const me = staff("order.manage");
  if (!approve && (note?.trim().length ?? 0) < 5) throw new AppError("note", "Tell the learner why it was not approved (5 characters or more).", 422);
  await decideRefund(refundId, approve, note);
  mutate((d) => audit(d, me, approve ? "refund.approved" : "refund.rejected", `Refund ${refundId}`, note ?? ""));
}

export async function saveCoupon(c: Omit<Coupon, "id" | "used"> & { id?: string }): Promise<void> {
  await delay(150);
  const me = staff("coupon.manage");
  const code = c.code.trim().toUpperCase();
  const s = store.getState();
  if (!/^[A-Z0-9]{4,20}$/.test(code)) throw new AppError("code", "The code needs 4 to 20 letters or numbers.", 422);
  if (s.coupons.some((x) => x.code === code && x.id !== c.id)) throw new AppError("code_taken", "That code already exists.", 409);
  if (!(c.value > 0) || (c.type === "percent" && c.value > 100)) throw new AppError("value", c.type === "percent" ? "A percentage must be between 1 and 100." : "A flat discount must be above zero.", 422);
  if (new Date(c.endsAt) <= new Date(c.startsAt)) throw new AppError("dates", "The end date must be after the start date.", 422);
  if (c.usageLimit !== undefined && c.usageLimit < 1) throw new AppError("limit", "A usage limit must be at least 1.", 422);
  mutate((d) => {
    const i = d.coupons.findIndex((x) => x.id === c.id);
    if (i >= 0) d.coupons[i] = { ...d.coupons[i], ...c, code, id: c.id! };
    else d.coupons.push({ ...c, code, id: uid("cp"), used: 0 });
    audit(d, me, "coupon.saved", `Coupon ${code}`, `${c.type} ${c.value}`);
  });
}

export async function savePlan(p: MembershipPlan): Promise<void> {
  await delay(150);
  const me = staff("order.manage");
  if (p.name.trim().length < 2 || p.monthlyPaise <= 0 || p.annualPaise <= 0) throw new AppError("plan", "A plan needs a name and prices above zero.", 422);
  if (p.annualPaise >= p.monthlyPaise * 12) throw new AppError("annual", "The yearly price should be lower than twelve monthly payments.", 422);
  if (p.discountPct < 0 || p.discountPct > 50) throw new AppError("discount", "The discount must be between 0 and 50%.", 422);
  mutate((d) => {
    const i = d.plans.findIndex((x) => x.id === p.id);
    if (i >= 0) d.plans[i] = { ...p, features: p.features.filter((f) => f.trim()) };
    audit(d, me, "plan.saved", `Plan ${p.name}`, `₹${p.monthlyPaise / 100} / ₹${p.annualPaise / 100}`);
  });
}

export async function adminGrantMembership(email: string, planId: string, billing: "monthly" | "annual"): Promise<void> {
  if (API_MODE) return void (await api("POST", "/api/admin/memberships/grant", { email, planId, billing }), await loadAdminCommerce());
  await delay(200);
  const me = staff("order.manage");
  const s = store.getState();
  const user = s.users.find((u) => u.email.toLowerCase() === email.trim().toLowerCase());
  if (!user) throw new AppError("no_user", "No learner has this email address.", 404);
  if (!s.plans.some((p) => p.id === planId)) throw new AppError("plan", "Choose a plan.", 422);
  mutate((d) => {
    activateSubscription(d, user.id, planId, billing);
    audit(d, me, "membership.granted", `User ${user.email}`, `${planId} ${billing}`);
  });
}

export async function adminCancelSubscription(subId: string, immediately: boolean): Promise<void> {
  if (API_MODE) return void (await api("POST", `/api/admin/subscriptions/${subId}/cancel`, { immediately }), await loadAdminCommerce());
  await delay(150);
  const me = staff("order.manage");
  mutate((d) => {
    const sub = d.subscriptions.find((x) => x.id === subId);
    if (!sub) return;
    if (immediately) {
      sub.status = "expired";
      sub.cancelAtPeriodEnd = true;
      for (const e of d.enrolments) if (e.userId === sub.userId && e.source === "membership") e.status = "expired";
    } else sub.cancelAtPeriodEnd = true;
    audit(d, me, "membership.cancelled", `Subscription ${sub.id}`, immediately ? "Ended now" : "Ends at the period end");
  });
}

// ---- Support and doubts (FR-ADM-21, 22) ----

export async function adminReplyTicket(ticketId: string, text: string, status: "pending" | "resolved" | "open" = "pending"): Promise<void> {
  const me = staff("support.manage");
  if (text.trim().length < 3) throw new AppError("too_short", "Write a reply.", 422);
  await staffReplyTicket(ticketId, me.id, text, status);
}

export async function addInternalNote(ticketId: string, text: string): Promise<void> {
  const me = staff("support.manage");
  if (text.trim().length < 3) throw new AppError("too_short", "Write the note.", 422);
  if (API_MODE) return void (await api("POST", `/api/admin/tickets/${ticketId}/notes`, { text }), await loadSupportDesk());
  await delay(100);
  mutate((d) => {
    const t = d.tickets.find((x) => x.id === ticketId);
    if (t) (t.internalNotes ??= []).push({ id: uid("in"), by: me.id, byName: me.fullName, text: text.trim(), createdAt: nowIso() });
  });
}

export async function updateTicket(ticketId: string, patch: { assigneeId?: string; priority?: "low" | "normal" | "high"; status?: "open" | "pending" | "resolved" | "closed" }): Promise<void> {
  const me = staff("support.manage");
  if (API_MODE) return void (await api("PUT", `/api/admin/tickets/${ticketId}`, "assigneeId" in patch ? { ...patch, assigneeId: patch.assigneeId ?? null } : patch), await loadSupportDesk());
  await delay(100);
  mutate((d) => {
    const t = d.tickets.find((x) => x.id === ticketId);
    if (!t) return;
    Object.assign(t, patch);
    t.updatedAt = nowIso();
    audit(d, me, "ticket.updated", `Ticket ${t.ticketNo}`, Object.entries(patch).map(([k, v]) => `${k}=${v}`).join(", "));
  });
}

export async function assignDoubt(doubtId: string, assigneeId: string | undefined, escalate = false): Promise<void> {
  const me = staff("support.manage");
  if (API_MODE) return void (await api("POST", `/api/admin/doubts/${doubtId}/assign`, { assigneeId: assigneeId ?? null, escalate }), await loadStaffDoubts());
  await delay(100);
  mutate((d) => {
    const x = d.doubts.find((y) => y.id === doubtId);
    if (!x) return;
    x.assigneeId = assigneeId;
    if (escalate) x.escalated = true;
    audit(d, me, escalate ? "doubt.escalated" : "doubt.assigned", `Doubt ${doubtId}`, assigneeId ?? "unassigned");
  });
}

export async function adminReplyDoubt(doubtId: string, text: string): Promise<void> {
  const me = staff("support.manage");
  if (text.trim().length < 5) throw new AppError("too_short", "Write an answer of at least 5 characters.", 422);
  await staffReplyDoubt(doubtId, me.id, text);
}

// ---- Notifications (FR-ADM-24) ----

export async function saveTemplate(t: NotificationTemplate): Promise<void> {
  await delay(120);
  const me = staff("content.manage");
  if (t.subject.trim().length < 3 || t.body.trim().length < 10) throw new AppError("template", "A template needs a subject and a body of at least 10 characters.", 422);
  if (t.enabled && t.channels.length === 0) throw new AppError("channels", "Choose at least one channel, or switch the template off.", 422);
  mutate((d) => {
    const i = d.templates.findIndex((x) => x.id === t.id);
    if (i >= 0) d.templates[i] = t;
    audit(d, me, "template.saved", `Template ${t.key}`, t.enabled ? "On" : "Off");
  });
}

export async function sendTestNotification(templateId: string): Promise<void> {
  await delay(150);
  const me = staff("content.manage");
  mutate((d) => {
    const t = d.templates.find((x) => x.id === templateId);
    if (!t) return;
    const fill = (s: string) => s.replace(/\{\{(\w+)\}\}/g, (_, k: string) => ({ site: d.settings.branding.name, name: me.fullName, link: "/dashboard", code: "123456" } as Record<string, string>)[k] ?? `[${k}]`);
    mail(d, me.email, `[Test] ${fill(t.subject)}`, fill(t.body));
  });
}

// ---- Leads, roles, settings (FR-ROLE-02, FR-ADM-20, 27..29) ----

export async function updateLead(id: string, patch: Pick<Lead, "status" | "note">): Promise<void> {
  await delay(100);
  const me = staff("lead.view");
  mutate((d) => {
    const l = d.leads.find((x) => x.id === id);
    if (!l) return;
    Object.assign(l, patch);
    audit(d, me, "lead.updated", `Lead ${l.email}`, patch.status ?? "");
  });
}

export async function saveRolePermissions(role: Role, permissions: string[]): Promise<void> {
  await delay(150);
  const me = staff("role.manage");
  if (role === "super_admin") throw new AppError("protected", "The super admin role always has every permission.", 422);
  if (permissions.some((p) => !ALL_PERMISSIONS.includes(p))) throw new AppError("bad_permission", "Unknown permission.", 422);
  mutate((d) => {
    d.rolePermissions[role] = [...new Set(permissions)];
    audit(d, me, "role.permissions_changed", `Role ${role}`, `${permissions.length} permissions`);
  });
}

export async function saveSettings(patch: Partial<SiteSettings>): Promise<void> {
  await delay(150);
  const me = staff("settings.manage");
  if (patch.tax) {
    if (!GSTIN_PATTERN.test(patch.tax.gstin.trim().toUpperCase())) throw new AppError("gstin", "That GSTIN doesn't look right. It has 15 characters, for example 27AAAAA0000A1Z5.", 422);
    if (!/^\d{2}$/.test(patch.tax.stateCode)) throw new AppError("state", "The state code is two digits, such as 27.", 422);
    if (!/^\d{6}$/.test(patch.tax.sac)) throw new AppError("sac", "The SAC code has six digits.", 422);
    if (patch.tax.defaultRateBp < 0 || patch.tax.defaultRateBp > 2800) throw new AppError("rate", "The GST rate must be between 0% and 28%.", 422);
  }
  if (patch.refund && (patch.refund.windowDays < 0 || patch.refund.maxConsumedPct < 0 || patch.refund.maxConsumedPct > 100)) throw new AppError("refund", "Check the refund numbers.", 422);
  if (patch.certificate && (patch.certificate.minCompletionPct < 1 || patch.certificate.minCompletionPct > 100)) throw new AppError("cert", "The completion needed for a certificate is between 1% and 100%.", 422);
  if (patch.branding && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(patch.branding.supportEmail)) throw new AppError("email", "Enter a valid support email.", 422);
  mutate((d) => {
    d.settings = { ...d.settings, ...patch };
    audit(d, me, "settings.saved", "Settings", Object.keys(patch).join(", "));
  });
}

