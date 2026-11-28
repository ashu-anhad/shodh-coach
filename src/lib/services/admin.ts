import {
  checkBlock, checkBundle, checkCategoryName, checkCoupon, checkExtendDays, checkHelpArticle, checkMentorPrices, checkPlan, checkReason, checkResource, checkRolePermissions, checkRoles,
  checkSettings, checkSiteContent, checkStage, checkTemplate, checkTestimonial, importColumns, MAX_IMPORT_ROWS, normaliseCouponCode, parseImportRow, slugify,
} from "../adminRules";
import { api, apiForm, loadAdminCommerce, loadAdminData, loadStaffDoubts, loadSupportDesk, refreshAdmin } from "../api/client";
import { bumpLists } from "../api/lists";
import { API_MODE } from "../api/mode";
import { ALL_PERMISSIONS, can } from "../permissions";
import { quote } from "../pricing";
import { mutate, store } from "../store";
import { parseCsv } from "../studio";
import { fillTemplate, isTemplateKey, TEMPLATE_SPECS, type TemplateKey } from "../templates";
import type { AppState, Bundle, Category, Coupon, HelpArticle, Lead, Mentor, MembershipPlan, NotificationTemplate, PhdStage, ResourceItem, Role, SiteContent, SiteSettings, Testimonial, User } from "../types";
import { AppError, delay, nowIso, uid } from "./base";
import { decideRefund } from "./refunds";
import { activateSubscription } from "./membership";
import { markPaid, nextOrderNo } from "./orders";
import { staffReplyDoubt } from "./doubts";
import { staffReplyTicket } from "./tickets";

/*
 * Admin back office. In API mode every action goes to `/api/admin/*`, where the permission is checked and the audit entry
 * written; the browser then refreshes what it shows. The demo branch runs the same rules (`src/lib/adminRules.ts`) in the
 * browser store.
 */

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

/** API mode: run the call, then refresh open admin lists. */
async function remote(method: string, path: string, body?: unknown, after?: () => Promise<unknown>) {
  const r = await api(method, path, body);
  bumpLists();
  if (after) await after();
  return r;
}

// ---- Users (FR-ADM-02..04) ----

export async function setUserBlocked(userId: string, blocked: boolean): Promise<void> {
  if (API_MODE) return void (await remote("POST", `/api/admin/users/${userId}/block`, { blocked }));
  await delay(150);
  const me = staff("user.manage");
  const u = store.getState().users.find((x) => x.id === userId);
  if (!u) throw new AppError("not_found", "User not found.", 404);
  if (blocked) checkBlock(u, me.id);
  mutate((d) => {
    const x = d.users.find((y) => y.id === userId)!;
    x.status = blocked ? "blocked" : "active";
    audit(d, me, blocked ? "user.blocked" : "user.unblocked", `User ${u.email}`, blocked ? "Account blocked" : "Account reactivated");
    if (blocked && d.sessionUserId === userId) d.sessionUserId = null;
  });
}

export async function setUserRoles(userId: string, roles: Role[]): Promise<void> {
  if (API_MODE) return void (await remote("PUT", `/api/admin/users/${userId}/roles`, { roles }));
  await delay(150);
  const me = staff("role.manage");
  const u = store.getState().users.find((x) => x.id === userId);
  if (!u) throw new AppError("not_found", "User not found.", 404);
  checkRoles(roles, { self: u.id === me.id });
  mutate((d) => {
    d.users.find((x) => x.id === userId)!.roles = roles;
    audit(d, me, "user.roles_changed", `User ${u.email}`, `Roles: ${roles.join(", ")}`);
  });
}

export async function adminEnrol(userId: string, courseId: string, days?: number): Promise<void> {
  if (API_MODE) return void (await remote("POST", `/api/admin/users/${userId}/enrolments`, { courseId, days }));
  await delay(150);
  const me = staff("enrolment.manage");
  if (days !== undefined) checkExtendDays(days);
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
  if (API_MODE) return void (await remote("POST", `/api/admin/enrolments/${enrolmentId}/extend`, { days }));
  await delay(150);
  const me = staff("enrolment.manage");
  checkExtendDays(days);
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
  if (API_MODE) return void (await remote("POST", `/api/admin/enrolments/${enrolmentId}/revoke`, { reason }));
  await delay(150);
  const me = staff("enrolment.manage");
  checkReason(reason);
  mutate((d) => {
    const e = d.enrolments.find((x) => x.id === enrolmentId);
    if (!e) return;
    e.status = "revoked";
    audit(d, me, "enrolment.revoked", `Enrolment ${e.id}`, reason.trim());
  });
}

export async function sendPasswordReset(userId: string): Promise<void> {
  if (API_MODE) return void (await remote("POST", `/api/admin/users/${userId}/password-reset`));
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
  if (API_MODE) return (await remote("POST", "/api/admin/users/import", { csv: text })) as { created: number; skipped: number; errors: string[] };
  await delay(300);
  const me = staff("user.manage");
  const rows = parseCsv(text).filter((r) => r.some((c) => c.trim()));
  const { start, idx } = importColumns(rows);
  if (rows.length - start > MAX_IMPORT_ROWS) throw new AppError("too_many", `Import at most ${MAX_IMPORT_ROWS} people at a time.`, 422);
  const errors: string[] = [];
  let created = 0;
  let skipped = 0;
  mutate((d) => {
    for (let i = start; i < rows.length; i++) {
      const row = parseImportRow(rows[i], idx);
      if (typeof row === "string") { errors.push(`Row ${i + 1}: ${row}`); continue; }
      if (d.users.some((u) => u.email.toLowerCase() === row.email || (row.mobile && u.mobile === row.mobile))) { skipped++; continue; }
      const id = uid("u");
      d.users.push({ id, email: row.email, password: "", fullName: row.name, mobile: row.mobile, roles: ["learner"], status: "active", emailVerified: false, onboarded: false, policiesAccepted: false, marketingOptIn: false, createdAt: nowIso(), notifPrefs: structuredClone(d.users[0].notifPrefs) });
      const token = uid("reset");
      d.tokens.push({ token, userId: id, kind: "reset_password", expiresAt: new Date(Date.now() + 7 * 86400e3).toISOString() });
      mail(d, row.email, "Your ShodhCoach account", `Hi ${row.name}, an account was created for you. Choose a password to start.`, `/reset-password?token=${token}`);
      created++;
    }
    audit(d, me, "user.imported", "Users", `${created} created, ${skipped} skipped, ${errors.length} errors`);
  });
  return { created, skipped, errors };
}

// ---- Catalogue: categories, stages, bundles (FR-ADM-07..09, FR-BUN-01) ----

export async function saveCategory(c: Category): Promise<void> {
  if (API_MODE) return void (await remote("POST", "/api/admin/categories", { id: c.id || undefined, name: c.name }, refreshAdmin));
  await delay(120);
  const me = staff("course.manage");
  checkCategoryName(c.name);
  mutate((d) => {
    const i = d.categories.findIndex((x) => x.id === c.id);
    const next = { ...c, name: c.name.trim(), slug: c.slug || slugify(c.name) };
    if (i >= 0) d.categories[i] = next;
    else d.categories.push({ ...next, id: `cat-${slugify(c.name)}-${Math.random().toString(36).slice(2, 4)}`, slug: slugify(c.name) });
    audit(d, me, "category.saved", `Category ${next.name}`, i >= 0 ? "Renamed" : "Created");
  });
}

export async function deleteCategory(id: string): Promise<void> {
  if (API_MODE) return void (await remote("DELETE", `/api/admin/categories/${id}`, undefined, refreshAdmin));
  await delay(120);
  const me = staff("course.manage");
  if (store.getState().courses.some((c) => c.categoryId === id)) throw new AppError("in_use", "Courses still use this category. Move them first.", 409);
  mutate((d) => {
    d.categories = d.categories.filter((c) => c.id !== id);
    audit(d, me, "category.deleted", `Category ${id}`, "Deleted");
  });
}

export async function saveStage(stage: PhdStage): Promise<void> {
  if (API_MODE) return void (await remote("PUT", `/api/admin/stages/${stage.id}`, { title: stage.title, summary: stage.summary }, refreshAdmin));
  await delay(120);
  const me = staff("course.manage");
  checkStage(stage);
  mutate((d) => {
    const s = d.stages.find((x) => x.id === stage.id);
    if (s) Object.assign(s, { title: stage.title.trim(), summary: stage.summary.trim() });
    audit(d, me, "stage.saved", `Stage ${stage.id}`, stage.title);
  });
}

export async function saveBundle(b: Bundle): Promise<string> {
  if (API_MODE) {
    const { id } = (await remote("POST", "/api/admin/bundles", { ...b, id: b.id || undefined, slug: b.slug || undefined }, refreshAdmin)) as { id: string };
    return id;
  }
  await delay(200);
  const me = staff("bundle.manage");
  const s = store.getState();
  checkBundle(b, s.courses.filter((c) => b.courseIds.includes(c.id)).reduce((t, c) => t + c.pricePaise, 0));
  const id = b.id || `b${String(s.bundles.length + 1).padStart(2, "0")}-${Math.random().toString(36).slice(2, 4)}`;
  const sl = b.slug || slugify(b.title);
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
  if (API_MODE) return void (await remote("PUT", `/api/admin/mentors/${userId}`, patch, refreshAdmin));
  await delay(150);
  const me = staff("session.manage");
  const s = store.getState();
  const exists = s.mentors.some((m) => m.userId === userId);
  const u = s.users.find((x) => x.id === userId);
  if (!u) throw new AppError("not_found", "User not found.", 404);
  checkMentorPrices(patch);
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
  if (API_MODE) return void (await remote("PUT", "/api/admin/content", patch, refreshAdmin));
  await delay(150);
  const me = staff("content.manage");
  checkSiteContent(patch);
  mutate((d) => {
    Object.assign(d.siteContent, patch);
    audit(d, me, "content.saved", "Site content", Object.keys(patch).join(", "));
  });
}

export async function saveHelpArticle(a: Omit<HelpArticle, "id" | "helpful"> & { id?: string }): Promise<void> {
  if (API_MODE) return void (await remote("POST", "/api/admin/help", { id: a.id, slug: a.slug || undefined, category: a.category, title: a.title, body: a.body }, refreshAdmin));
  await delay(150);
  const me = staff("content.manage");
  checkHelpArticle(a);
  mutate((d) => {
    const i = d.helpArticles.findIndex((x) => x.id === a.id);
    if (i >= 0) d.helpArticles[i] = { ...d.helpArticles[i], ...a, id: a.id! };
    else d.helpArticles.push({ ...a, id: uid("h"), slug: a.slug || slugify(a.title), helpful: 0 });
    audit(d, me, "help.saved", `Help ${a.title}`, "Saved");
  });
}

export async function deleteHelpArticle(id: string): Promise<void> {
  if (API_MODE) return void (await remote("DELETE", `/api/admin/help/${id}`, undefined, refreshAdmin));
  await delay(100);
  const me = staff("content.manage");
  mutate((d) => { d.helpArticles = d.helpArticles.filter((x) => x.id !== id); audit(d, me, "help.deleted", `Help ${id}`, "Deleted"); });
}

export async function saveTestimonial(t: Omit<Testimonial, "id"> & { id?: string }): Promise<void> {
  if (API_MODE) return void (await remote("POST", "/api/admin/testimonials", { ...t, courseId: t.courseId || undefined }, refreshAdmin));
  await delay(150);
  const me = staff("content.manage");
  checkTestimonial(t);
  mutate((d) => {
    const i = d.testimonials.findIndex((x) => x.id === t.id);
    if (i >= 0) d.testimonials[i] = { ...t, id: t.id! };
    else d.testimonials.push({ ...t, id: uid("tm") });
    audit(d, me, "testimonial.saved", `Testimonial ${t.name}`, t.featured ? "Featured" : "Not featured");
  });
}

export async function deleteTestimonial(id: string): Promise<void> {
  if (API_MODE) return void (await remote("DELETE", `/api/admin/testimonials/${id}`, undefined, refreshAdmin));
  await delay(100);
  const me = staff("content.manage");
  mutate((d) => { d.testimonials = d.testimonials.filter((x) => x.id !== id); audit(d, me, "testimonial.deleted", `Testimonial ${id}`, "Deleted"); });
}

// ---- Resources and certificates (FR-ADM-12, 13) ----

/** With a `file` (API mode), the file is uploaded and its size and format replace the typed ones. */
export async function saveResource(r: Omit<ResourceItem, "id" | "downloads"> & { id?: string }, file?: File): Promise<void> {
  if (API_MODE) {
    if (!r.id && !file) throw new AppError("file_required", "Choose the file to upload.", 422);
    checkResource(r, !!file);
    const form = new FormData();
    form.set("data", JSON.stringify({ ...r, courseId: r.access === "course" ? r.courseId : undefined }));
    if (file) form.append("files", file);
    await apiForm("/api/admin/resources", form);
    bumpLists();
    return refreshAdmin();
  }
  await delay(150);
  const me = staff("content.manage");
  checkResource(r);
  mutate((d) => {
    const i = d.resources.findIndex((x) => x.id === r.id);
    if (i >= 0) d.resources[i] = { ...d.resources[i], ...r, id: r.id!, courseId: r.access === "course" ? r.courseId : undefined };
    else d.resources.push({ ...r, id: uid("r"), downloads: 0, courseId: r.access === "course" ? r.courseId : undefined });
    audit(d, me, "resource.saved", `Resource ${r.title}`, "Saved");
  });
}

export async function deleteResource(id: string): Promise<void> {
  if (API_MODE) return void (await remote("DELETE", `/api/admin/resources/${id}`, undefined, refreshAdmin));
  await delay(100);
  const me = staff("content.manage");
  mutate((d) => { d.resources = d.resources.filter((x) => x.id !== id); audit(d, me, "resource.deleted", `Resource ${id}`, "Deleted"); });
}

export async function revokeCertificate(id: string, reason: string): Promise<void> {
  if (API_MODE) return void (await remote("POST", `/api/admin/certificates/${id}/revoke`, { reason }));
  await delay(150);
  const me = staff("course.manage");
  checkReason(reason);
  mutate((d) => {
    const c = d.certificates.find((x) => x.id === id);
    if (!c) return;
    c.status = "revoked";
    c.revokedReason = reason.trim();
    audit(d, me, "certificate.revoked", `Certificate ${c.certificateNo}`, reason.trim());
  });
}

export async function reinstateCertificate(id: string): Promise<void> {
  if (API_MODE) return void (await remote("POST", `/api/admin/certificates/${id}/reinstate`));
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
  if (API_MODE) return void (await remote("POST", `/api/admin/certificates/${id}/name`, { approve }, loadAdminData));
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

/** API mode only: a flagged payment was refunded by hand in the gateway's dashboard. */
export async function resolveFlaggedPayment(paymentId: string, note: string): Promise<void> {
  await remote("POST", `/api/admin/payments/${paymentId}/resolve`, { note });
}

/** Marks a pending order paid after checking with the gateway (FR-ADM-14 "Reconcile now"). */
export async function reconcileOrder(orderId: string): Promise<void> {
  if (API_MODE) return void (await remote("POST", `/api/admin/orders/${orderId}/reconcile`, undefined, loadAdminCommerce));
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
    const { order } = (await remote("POST", "/api/admin/orders/offline", input, loadAdminCommerce)) as { order: { id: string } };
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
  if (API_MODE) return void (await decideRefund(refundId, approve, note), bumpLists()); // the server checks the permission and writes the audit entry
  const me = staff("order.manage");
  if (!approve && (note?.trim().length ?? 0) < 5) throw new AppError("note", "Tell the learner why it was not approved (5 characters or more).", 422);
  await decideRefund(refundId, approve, note);
  mutate((d) => audit(d, me, approve ? "refund.approved" : "refund.rejected", `Refund ${refundId}`, note ?? ""));
}

export async function saveCoupon(c: Omit<Coupon, "id" | "used"> & { id?: string }): Promise<void> {
  if (API_MODE) return void (await remote("POST", "/api/admin/coupons", c, loadAdminData));
  await delay(150);
  const me = staff("coupon.manage");
  checkCoupon(c);
  const code = normaliseCouponCode(c.code);
  if (store.getState().coupons.some((x) => x.code === code && x.id !== c.id)) throw new AppError("code_taken", "That code already exists.", 409);
  mutate((d) => {
    const i = d.coupons.findIndex((x) => x.id === c.id);
    if (i >= 0) d.coupons[i] = { ...d.coupons[i], ...c, code, id: c.id! };
    else d.coupons.push({ ...c, code, id: uid("cp"), used: 0 });
    audit(d, me, "coupon.saved", `Coupon ${code}`, `${c.type} ${c.value}`);
  });
}

export async function savePlan(p: MembershipPlan): Promise<void> {
  if (API_MODE) return void (await remote("PUT", `/api/admin/plans/${p.id}`, p, refreshAdmin));
  await delay(150);
  const me = staff("order.manage");
  checkPlan(p);
  mutate((d) => {
    const i = d.plans.findIndex((x) => x.id === p.id);
    if (i >= 0) d.plans[i] = { ...p, features: p.features.filter((f) => f.trim()) };
    audit(d, me, "plan.saved", `Plan ${p.name}`, `₹${p.monthlyPaise / 100} / ₹${p.annualPaise / 100}`);
  });
}

export async function adminGrantMembership(email: string, planId: string, billing: "monthly" | "annual"): Promise<void> {
  if (API_MODE) return void (await remote("POST", "/api/admin/memberships/grant", { email, planId, billing }, loadAdminCommerce));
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
  if (API_MODE) return void (await remote("POST", `/api/admin/subscriptions/${subId}/cancel`, { immediately }, loadAdminCommerce));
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
  if (API_MODE) return void (await remote("PUT", `/api/admin/templates/${t.key}`, { subject: t.subject, body: t.body, channels: t.channels, enabled: t.enabled }, loadAdminData));
  await delay(120);
  const me = staff("content.manage");
  checkTemplate(t, isTemplateKey(t.key) ? TEMPLATE_SPECS[t.key as TemplateKey].vars : undefined);
  mutate((d) => {
    const i = d.templates.findIndex((x) => x.id === t.id);
    if (i >= 0) d.templates[i] = t;
    audit(d, me, "template.saved", `Template ${t.key}`, t.enabled ? "On" : "Off");
  });
}

/** Sends the template, filled with sample values, to the admin's own email (the mailbox in the demo). */
export async function sendTestNotification(templateId: string): Promise<void> {
  const tpl = store.getState().templates.find((x) => x.id === templateId);
  if (API_MODE) return void (tpl && (await remote("POST", `/api/admin/templates/${tpl.key}/test`)));
  await delay(150);
  const me = staff("content.manage");
  mutate((d) => {
    const t = d.templates.find((x) => x.id === templateId);
    if (!t) return;
    const sample = isTemplateKey(t.key) ? TEMPLATE_SPECS[t.key as TemplateKey].sample : {};
    const vars = { ...sample, site: d.settings.branding.name, name: me.fullName };
    mail(d, me.email, `[Test] ${fillTemplate(t.subject, vars)}`, fillTemplate(t.body, vars));
  });
}

// ---- Leads, roles, settings (FR-ROLE-02, FR-ADM-20, 27..29) ----

export async function updateLead(id: string, patch: Pick<Lead, "status" | "note">): Promise<void> {
  if (API_MODE) return void (await remote("PUT", `/api/admin/leads/${id}`, { status: patch.status ?? "new", note: patch.note }));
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
  if (API_MODE) return void (await remote("PUT", `/api/admin/roles/${role}`, { permissions }, loadAdminData));
  await delay(150);
  const me = staff("role.manage");
  checkRolePermissions(role, permissions, ALL_PERMISSIONS);
  mutate((d) => {
    d.rolePermissions[role] = [...new Set(permissions)];
    audit(d, me, "role.permissions_changed", `Role ${role}`, `${permissions.length} permissions`);
  });
}

export async function saveSettings(patch: Partial<SiteSettings>): Promise<void> {
  if (API_MODE) return void (await remote("PUT", "/api/admin/settings", patch, refreshAdmin));
  await delay(150);
  const me = staff(patch.certificate && Object.keys(patch).length === 1 ? ["settings.manage", "course.manage"] : "settings.manage");
  checkSettings(patch);
  mutate((d) => {
    d.settings = { ...d.settings, ...patch };
    audit(d, me, "settings.saved", "Settings", Object.keys(patch).join(", "));
  });
}
