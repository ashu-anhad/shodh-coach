import { asc, eq, sql } from "drizzle-orm";

import { ROLE_PERMISSIONS } from "~/data/roles";
import { checkCoupon, checkPlan, checkRolePermissions, checkSettings, checkTemplate, normaliseCouponCode } from "~/lib/adminRules";
import { AppError } from "~/lib/errors";
import { fillTemplate, isTemplateKey, mergeTemplates, TEMPLATE_SPECS, type TemplateKey } from "~/lib/templates";
import type { Coupon, Lead, MembershipPlan, NotificationTemplate, Role, SiteSettings } from "~/lib/types";
import { recordAudit } from "../audit";
import { invalidatePublic } from "../catalogue/cache";
import { siteSettings, toCoupon } from "../commerce/state";
import type { Db } from "../db/client";
import * as t from "../db/schema";
import { enqueue } from "../jobs/runner";
import type { Actor } from "./people";

/** Every permission code the system knows. New codes are added to `src/data/roles.ts`. */
export const ALL_PERMISSIONS = [...new Set(Object.values(ROLE_PERMISSIONS).flat())].sort();

// ---- Coupons and plans (FR-ADM-15, 16) ----


export async function listCoupons(db: Db) {
  return (await db.select().from(t.coupons).orderBy(asc(t.coupons.code))).map(toCoupon);
}

/** The code and the usage count are kept as they are on an edit: the count only moves with orders. */
export async function saveCoupon(db: Db, actor: Actor, c: Omit<Coupon, "id" | "used"> & { id?: string }) {
  checkCoupon(c);
  const code = normaliseCouponCode(c.code);
  return db.transaction(async (tx) => {
    const [clash] = await tx.select({ id: t.coupons.id }).from(t.coupons).where(eq(t.coupons.code, code)).limit(1);
    if (clash && clash.id !== c.id) throw new AppError("code_taken", "That code already exists.", 409);
    const values = { code, type: c.type, value: c.value, maxDiscountPaise: c.maxDiscountPaise ?? null, minOrderPaise: c.minOrderPaise ?? null, startsAt: new Date(c.startsAt), endsAt: new Date(c.endsAt), usageLimit: c.usageLimit ?? null, perUserLimit: c.perUserLimit ?? null, firstPurchaseOnly: c.firstPurchaseOnly, active: c.active };
    const [row] = c.id ? await tx.update(t.coupons).set(values).where(eq(t.coupons.id, c.id)).returning() : await tx.insert(t.coupons).values(values).returning();
    if (!row) throw new AppError("not_found", "Coupon not found.", 404);
    await recordAudit(tx, { actorId: actor.id, action: "coupon.saved", entity: `Coupon ${code}`, detail: `${c.type} ${c.value}${c.active ? "" : ", paused"}` });
    return toCoupon(row);
  });
}

/** Plans are fixed (Basic, Pro, Premium); their prices, features and discount can change. Existing subscriptions renew at the new price. */
export async function savePlan(db: Db, actor: Actor, p: MembershipPlan) {
  checkPlan(p);
  await db.transaction(async (tx) => {
    const [row] = await tx.update(t.plans).set({ name: p.name.trim().slice(0, 60), tagline: p.tagline.slice(0, 200), monthlyPaise: p.monthlyPaise, annualPaise: p.annualPaise, features: p.features.map((f) => f.trim().slice(0, 200)).filter(Boolean).slice(0, 20), highlight: !!p.highlight, discountPct: p.discountPct }).where(eq(t.plans.id, p.id)).returning();
    if (!row) throw new AppError("not_found", "Plan not found.", 404);
    await recordAudit(tx, { actorId: actor.id, action: "plan.saved", entity: `Plan ${row.name}`, detail: `₹${p.monthlyPaise / 100} / ₹${p.annualPaise / 100}` });
  });
  invalidatePublic();
}

// ---- Notification templates (FR-ADM-24) ----

export async function listTemplates(db: Db): Promise<NotificationTemplate[]> {
  const rows = await db.select().from(t.notificationTemplates);
  return mergeTemplates(rows.filter((r) => isTemplateKey(r.key)).map((r) => ({ id: r.id, key: r.key, name: r.name, channels: r.channels as NotificationTemplate["channels"], subject: r.subject, body: r.body, enabled: r.enabled })));
}

export async function saveTemplate(db: Db, actor: Actor, x: Pick<NotificationTemplate, "key" | "subject" | "body" | "channels" | "enabled">) {
  if (!isTemplateKey(x.key)) throw new AppError("not_found", "Template not found.", 404);
  const spec = TEMPLATE_SPECS[x.key as TemplateKey];
  checkTemplate(x, spec.vars);
  const values = { subject: x.subject.trim().slice(0, 300), body: x.body.trim().slice(0, 5000), channels: [...new Set(x.channels)], enabled: x.enabled };
  await db.transaction(async (tx) => {
    await tx.insert(t.notificationTemplates).values({ key: x.key, name: spec.name, ...values }).onConflictDoUpdate({ target: t.notificationTemplates.key, set: values });
    await recordAudit(tx, { actorId: actor.id, action: "template.saved", entity: `Template ${x.key}`, detail: x.enabled ? `On (${values.channels.join(", ")})` : "Off" });
  });
}

/** Sends the saved text, filled with sample values, to the admin's own email, even while the template is switched off. */
export async function sendTestTemplate(db: Db, actor: Actor, key: string, now = new Date()) {
  if (!isTemplateKey(key)) throw new AppError("not_found", "Template not found.", 404);
  const tpl = (await listTemplates(db)).find((x) => x.key === key)!;
  const [me] = await db.select({ email: t.users.email, fullName: t.users.fullName }).from(t.users).where(eq(t.users.id, actor.id)).limit(1);
  const vars = { ...TEMPLATE_SPECS[key as TemplateKey].sample, site: (await siteSettings(db)).branding.name, name: me.fullName };
  await enqueue(db, "email.send", { to: me.email, subject: `[Test] ${fillTemplate(tpl.subject, vars)}`, text: fillTemplate(tpl.body, vars), template: key }, now);
}

// ---- Leads (FR-ADM-20) ----

export async function updateLead(db: Db, actor: Actor, id: string, patch: { status: NonNullable<Lead["status"]>; note?: string }) {
  await db.transaction(async (tx) => {
    const [row] = await tx.update(t.leads).set({ status: patch.status, note: patch.note?.trim().slice(0, 2000) || null }).where(eq(t.leads.id, id)).returning();
    if (!row) throw new AppError("not_found", "Lead not found.", 404);
    await recordAudit(tx, { actorId: actor.id, action: "lead.updated", entity: `Lead ${row.email}`, detail: patch.status });
  });
}

// ---- Roles (FR-ROLE-02) ----

/** The live permission table, read on every request. The super admin role cannot be edited. */
export async function rolePermissionTable(db: Db): Promise<Record<Role, string[]>> {
  const rows = await db.select().from(t.rolePermissions);
  const table = Object.fromEntries(Object.keys(ROLE_PERMISSIONS).map((r) => [r, [] as string[]])) as Record<Role, string[]>;
  for (const r of rows) table[r.role as Role]?.push(r.permission);
  for (const k of Object.keys(table) as Role[]) table[k].sort();
  return table;
}

/** Applies at once: permissions are read from this table on every request. */
export async function saveRolePermissions(db: Db, actor: Actor, role: Role, permissions: string[]) {
  checkRolePermissions(role, permissions, ALL_PERMISSIONS);
  const next = [...new Set(permissions)];
  await db.transaction(async (tx) => {
    await tx.delete(t.rolePermissions).where(eq(t.rolePermissions.role, role));
    if (next.length) await tx.insert(t.rolePermissions).values(next.map((permission) => ({ role, permission })));
    await recordAudit(tx, { actorId: actor.id, action: "role.permissions_changed", entity: `Role ${role}`, detail: `${next.length} permissions: ${next.join(", ") || "none"}` });
  });
}

// ---- Settings (FR-ADM-27..29) ----

const SECTIONS = ["branding", "tax", "refund", "integrations", "maintenance", "certificate"] as const;

/** Saves whole sections (branding, tax ...). Invoices already issued keep the seller details they were issued with. */
export async function saveSettings(db: Db, actor: Actor, patch: Partial<SiteSettings>) {
  const keys = Object.keys(patch).filter((k): k is (typeof SECTIONS)[number] => (SECTIONS as readonly string[]).includes(k));
  if (!keys.length) throw new AppError("nothing", "Nothing to save.", 422);
  const clean: Partial<SiteSettings> = { ...patch };
  if (clean.tax) clean.tax = { ...clean.tax, gstin: clean.tax.gstin.trim().toUpperCase() };
  // Google sign-in follows the server environment (see adminData); a saved copy would only mislead.
  if (clean.integrations) { clean.integrations = { ...clean.integrations }; delete clean.integrations.google; }
  checkSettings(clean);
  await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('app_settings:settings'))`);
    const current = await siteSettings(tx);
    const next = { ...current, ...Object.fromEntries(keys.map((k) => [k, { ...(current[k] as object), ...(clean[k] as object) }])) } as SiteSettings;
    await tx.insert(t.appSettings).values({ key: "settings", value: next }).onConflictDoUpdate({ target: t.appSettings.key, set: { value: next, updatedAt: new Date() } });
    await recordAudit(tx, { actorId: actor.id, action: "settings.saved", entity: "Settings", detail: keys.join(", ") });
  });
  invalidatePublic();
}
