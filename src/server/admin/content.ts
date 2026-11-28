import { and, asc, eq, inArray, ne, sql } from "drizzle-orm";

import { DEFAULT_SITE_CONTENT } from "~/data/admin";
import { checkBundle, checkCategoryName, checkHelpArticle, checkMentorPrices, checkReason, checkResource, checkSiteContent, checkStage, checkTestimonial, slugify } from "~/lib/adminRules";
import { AppError } from "~/lib/errors";
import type { Bundle, Category, HelpArticle, Mentor, PhdStage, ResourceItem, SiteContent, Testimonial } from "~/lib/types";
import { recordAudit } from "../audit";
import { invalidatePublic } from "../catalogue/cache";
import type { Db } from "../db/client";
import * as t from "../db/schema";
import { notifyUser } from "../messages";
import { dbFileStore } from "../providers/files";
import type { Upload } from "../uploads";
import type { Actor } from "./people";

const shortId = () => Math.random().toString(36).slice(2, 6);

/** Runs a change in a transaction, then clears the public snapshot so visitors see it at once. */
async function publicChange<T>(db: Db, fn: (tx: Db) => Promise<T>): Promise<T> {
  const r = await db.transaction(fn);
  invalidatePublic();
  return r;
}

// ---- Categories and stages (FR-ADM-07..09) ----

export async function saveCategory(db: Db, actor: Actor, c: Pick<Category, "name"> & { id?: string }) {
  checkCategoryName(c.name);
  const name = c.name.trim().slice(0, 80);
  return publicChange(db, async (tx) => {
    if (c.id) {
      const [row] = await tx.update(t.categories).set({ name }).where(eq(t.categories.id, c.id)).returning();
      if (!row) throw new AppError("not_found", "Category not found.", 404);
      await recordAudit(tx, { actorId: actor.id, action: "category.saved", entity: `Category ${name}`, detail: "Renamed" });
      return row.id;
    }
    const base = slugify(name) || "category";
    const taken = (await tx.select({ id: t.categories.id }).from(t.categories).where(eq(t.categories.slug, base))).length > 0;
    const [row] = await tx.insert(t.categories).values({ id: `cat-${base}-${shortId()}`, slug: taken ? `${base}-${shortId()}` : base, name }).returning();
    await recordAudit(tx, { actorId: actor.id, action: "category.saved", entity: `Category ${name}`, detail: "Created" });
    return row.id;
  });
}

export async function deleteCategory(db: Db, actor: Actor, id: string) {
  await publicChange(db, async (tx) => {
    const [used] = await tx.select({ n: sql<number>`count(*)::int` }).from(t.courses).where(eq(t.courses.categoryId, id));
    if (used.n) throw new AppError("in_use", "Courses still use this category. Move them first.", 409);
    const [row] = await tx.delete(t.categories).where(eq(t.categories.id, id)).returning();
    if (!row) throw new AppError("not_found", "Category not found.", 404);
    await recordAudit(tx, { actorId: actor.id, action: "category.deleted", entity: `Category ${row.name}`, detail: "Deleted" });
  });
}

export async function saveStage(db: Db, actor: Actor, stage: Pick<PhdStage, "id" | "title" | "summary">) {
  checkStage(stage);
  await publicChange(db, async (tx) => {
    const [row] = await tx.update(t.stages).set({ title: stage.title.trim().slice(0, 120), summary: stage.summary.trim().slice(0, 1000) }).where(eq(t.stages.id, stage.id)).returning();
    if (!row) throw new AppError("not_found", "Stage not found.", 404);
    await recordAudit(tx, { actorId: actor.id, action: "stage.saved", entity: `Stage ${stage.id}`, detail: row.title });
  });
}

// ---- Bundles (FR-BUN-01) ----

export type BundleInput = Omit<Bundle, "id" | "slug"> & { id?: string; slug?: string };

export async function listBundles(db: Db): Promise<Bundle[]> {
  const rows = await db.select().from(t.bundles).orderBy(asc(t.bundles.id));
  const links = rows.length ? await db.select().from(t.bundleCourses).where(inArray(t.bundleCourses.bundleId, rows.map((b) => b.id))).orderBy(asc(t.bundleCourses.position)) : [];
  return rows.map((b) => ({
    id: b.id, slug: b.slug, title: b.title, subtitle: b.subtitle, description: b.description, type: b.type as Bundle["type"], stageId: b.stageId ?? undefined, courseIds: links.filter((l) => l.bundleId === b.id).map((l) => l.courseId),
    extras: b.extras, pricePaise: b.pricePaise, isLearningPath: b.isLearningPath, status: b.status as Bundle["status"], hue: b.hue,
  }));
}

export async function saveBundle(db: Db, actor: Actor, b: BundleInput): Promise<string> {
  const courseIds = [...new Set(b.courseIds)];
  return publicChange(db, async (tx) => {
    const courses = courseIds.length ? await tx.select({ id: t.courses.id, pricePaise: t.courses.pricePaise, status: t.courses.status }).from(t.courses).where(inArray(t.courses.id, courseIds)) : [];
    if (courses.length !== courseIds.length) throw new AppError("courses", "A course in this bundle no longer exists.", 422);
    if (b.status === "published" && courses.some((c) => c.status !== "published")) throw new AppError("courses", "Publish every course in the bundle before publishing the bundle.", 422);
    checkBundle({ ...b, courseIds }, courses.reduce((s, c) => s + c.pricePaise, 0));
    const slug = b.slug?.trim() || slugify(b.title);
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) throw new AppError("bad_slug", "The web address can only use lowercase letters, numbers and hyphens.", 422);
    if ((await tx.select({ id: t.bundles.id }).from(t.bundles).where(and(eq(t.bundles.slug, slug), b.id ? ne(t.bundles.id, b.id) : undefined))).length) throw new AppError("slug", "That web address is used by another bundle.", 409);
    const values = { slug, title: b.title.trim().slice(0, 200), subtitle: b.subtitle.slice(0, 300), description: b.description.slice(0, 10_000), type: b.type, stageId: b.stageId ?? null, extras: b.extras.map((x) => x.slice(0, 200)).slice(0, 20), pricePaise: b.pricePaise, isLearningPath: b.isLearningPath, status: b.status, hue: b.hue };
    let id = b.id;
    if (id) {
      const [row] = await tx.update(t.bundles).set(values).where(eq(t.bundles.id, id)).returning({ id: t.bundles.id });
      if (!row) throw new AppError("not_found", "Bundle not found.", 404);
    } else {
      id = (await tx.insert(t.bundles).values({ id: `b-${slug.slice(0, 40)}-${shortId()}`, ...values }).returning({ id: t.bundles.id }))[0].id;
    }
    await tx.delete(t.bundleCourses).where(eq(t.bundleCourses.bundleId, id));
    await tx.insert(t.bundleCourses).values(courseIds.map((courseId, position) => ({ bundleId: id!, courseId, position })));
    await recordAudit(tx, { actorId: actor.id, action: "bundle.saved", entity: `Bundle ${values.title}`, detail: `${courseIds.length} courses, status ${b.status}` });
    return id;
  });
}

// ---- Mentor profiles (FR-ADM-10) ----

export type MentorPatch = Partial<Pick<Mentor, "headline" | "bio" | "expertise" | "tools" | "languages" | "price30Paise" | "price60Paise">>;

/** Creates the profile (and gives the mentor role) when the person has none yet, then applies the changes. */
export async function saveMentorProfile(db: Db, actor: Actor, userId: string, patch: MentorPatch) {
  checkMentorPrices(patch);
  await publicChange(db, async (tx) => {
    const [u] = await tx.select().from(t.users).where(eq(t.users.id, userId)).for("update").limit(1);
    if (!u) throw new AppError("not_found", "User not found.", 404);
    const [existing] = await tx.select({ userId: t.mentors.userId }).from(t.mentors).where(eq(t.mentors.userId, userId)).limit(1);
    if (!existing) {
      await tx.insert(t.mentors).values({ userId, price30Paise: 99900, price60Paise: 179900 });
      if (!u.roles.includes("mentor")) await tx.update(t.users).set({ roles: [...u.roles, "mentor"] }).where(eq(t.users.id, userId));
    }
    const set = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined));
    if (Object.keys(set).length) await tx.update(t.mentors).set(set).where(eq(t.mentors.userId, userId));
    await recordAudit(tx, { actorId: actor.id, action: existing ? "mentor.updated" : "mentor.created", entity: `User ${u.email}`, detail: "Mentor profile saved" });
  });
}

// ---- Site content, help articles, testimonials (FR-ADM-11, FR-REV-06) ----

export async function siteContent(db: Db): Promise<SiteContent> {
  const [row] = await db.select().from(t.appSettings).where(eq(t.appSettings.key, "site_content")).limit(1);
  return { ...DEFAULT_SITE_CONTENT, ...((row?.value as Partial<SiteContent> | undefined) ?? {}) };
}

export async function saveSiteContent(db: Db, actor: Actor, patch: Partial<SiteContent>) {
  checkSiteContent(patch);
  await publicChange(db, async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('app_settings:site_content'))`); // two editors saving different parts both keep their change
    const next = { ...(await siteContent(tx)), ...patch };
    await tx.insert(t.appSettings).values({ key: "site_content", value: next }).onConflictDoUpdate({ target: t.appSettings.key, set: { value: next, updatedAt: new Date() } });
    await recordAudit(tx, { actorId: actor.id, action: "content.saved", entity: "Site content", detail: Object.keys(patch).join(", ") });
  });
}

export async function saveHelpArticle(db: Db, actor: Actor, a: Omit<HelpArticle, "id" | "helpful" | "slug"> & { id?: string; slug?: string }) {
  checkHelpArticle(a);
  return publicChange(db, async (tx) => {
    const values = { title: a.title.trim().slice(0, 200), body: a.body.trim().slice(0, 20_000), category: a.category.trim().slice(0, 60) || "General" };
    if (a.id) {
      const [row] = await tx.update(t.helpArticles).set(values).where(eq(t.helpArticles.id, a.id)).returning();
      if (!row) throw new AppError("not_found", "Article not found.", 404);
      await recordAudit(tx, { actorId: actor.id, action: "help.saved", entity: `Help ${values.title}`, detail: "Saved" });
      return row.id;
    }
    const base = slugify(a.slug || a.title).slice(0, 60) || "article";
    const taken = (await tx.select({ id: t.helpArticles.id }).from(t.helpArticles).where(eq(t.helpArticles.slug, base))).length > 0;
    const [row] = await tx.insert(t.helpArticles).values({ ...values, slug: taken ? `${base}-${shortId()}` : base }).returning();
    await recordAudit(tx, { actorId: actor.id, action: "help.saved", entity: `Help ${values.title}`, detail: "Created" });
    return row.id;
  });
}

export async function deleteHelpArticle(db: Db, actor: Actor, id: string) {
  await publicChange(db, async (tx) => {
    const [row] = await tx.delete(t.helpArticles).where(eq(t.helpArticles.id, id)).returning();
    if (!row) throw new AppError("not_found", "Article not found.", 404);
    await recordAudit(tx, { actorId: actor.id, action: "help.deleted", entity: `Help ${row.title}`, detail: "Deleted" });
  });
}

export async function listTestimonials(db: Db): Promise<Testimonial[]> {
  return (await db.select().from(t.testimonials).orderBy(asc(t.testimonials.name))).map((x) => ({ id: x.id, name: x.name, roleLine: x.roleLine, quote: x.quote, courseId: x.courseId ?? undefined, featured: x.featured, consent: x.consent }));
}

export async function saveTestimonial(db: Db, actor: Actor, x: Omit<Testimonial, "id"> & { id?: string }) {
  checkTestimonial(x);
  return publicChange(db, async (tx) => {
    const values = { name: x.name.trim().slice(0, 120), roleLine: x.roleLine.trim().slice(0, 200), quote: x.quote.trim().slice(0, 2000), courseId: x.courseId || null, featured: x.featured, consent: x.consent };
    const [row] = x.id ? await tx.update(t.testimonials).set(values).where(eq(t.testimonials.id, x.id)).returning() : await tx.insert(t.testimonials).values(values).returning();
    if (!row) throw new AppError("not_found", "Testimonial not found.", 404);
    await recordAudit(tx, { actorId: actor.id, action: "testimonial.saved", entity: `Testimonial ${values.name}`, detail: x.featured ? "Featured" : "Not featured" });
    return row.id;
  });
}

export async function deleteTestimonial(db: Db, actor: Actor, id: string) {
  await publicChange(db, async (tx) => {
    const [row] = await tx.delete(t.testimonials).where(eq(t.testimonials.id, id)).returning();
    if (!row) throw new AppError("not_found", "Testimonial not found.", 404);
    await recordAudit(tx, { actorId: actor.id, action: "testimonial.deleted", entity: `Testimonial ${row.name}`, detail: "Deleted" });
  });
}

// ---- Resource library (FR-ADM-12) ----

export type ResourceInput = Omit<ResourceItem, "id" | "downloads"> & { id?: string };

/** Saves a resource. With `file`, the file is stored (4 MB launch limit) and its size and format are taken from it. */
export async function saveResource(db: Db, actor: Actor, r: ResourceInput, file?: Upload) {
  if (!r.id && !file) throw new AppError("file_required", "Choose the file to upload.", 422);
  checkResource(r, !!file);
  return publicChange(db, async (tx) => {
    if (r.courseId && r.access === "course" && !(await tx.select({ id: t.courses.id }).from(t.courses).where(eq(t.courses.id, r.courseId))).length) throw new AppError("course", "Choose the course whose learners can download it.", 422);
    const fileId = file ? (await dbFileStore(tx).put({ ...file, ownerId: actor.id })).id : undefined;
    const ext = file?.name.split(".").pop()?.toUpperCase();
    const values = {
      title: r.title.trim().slice(0, 200), description: r.description.trim().slice(0, 2000), kind: r.kind, stageId: r.stageId, discipline: r.discipline.slice(0, 80) || "Any", access: r.access,
      courseId: r.access === "course" ? (r.courseId ?? null) : null, sizeKb: file ? Math.max(1, Math.ceil(file.data.length / 1024)) : r.sizeKb, format: (ext ?? r.format).slice(0, 12), ...(fileId ? { fileId } : {}),
    };
    let old: string | null = null;
    let row;
    if (r.id) {
      const [prev] = await tx.select({ fileId: t.resources.fileId }).from(t.resources).where(eq(t.resources.id, r.id)).for("update").limit(1);
      if (!prev) throw new AppError("not_found", "Resource not found.", 404);
      old = fileId ? prev.fileId : null;
      [row] = await tx.update(t.resources).set(values).where(eq(t.resources.id, r.id)).returning();
    } else {
      [row] = await tx.insert(t.resources).values(values).returning();
    }
    if (old) await tx.delete(t.files).where(eq(t.files.id, old)); // a replaced file is not kept
    await recordAudit(tx, { actorId: actor.id, action: "resource.saved", entity: `Resource ${values.title}`, detail: file ? `Saved with file ${file.name}` : "Saved" });
    return row.id;
  });
}

export async function deleteResource(db: Db, actor: Actor, id: string) {
  await publicChange(db, async (tx) => {
    const [row] = await tx.delete(t.resources).where(eq(t.resources.id, id)).returning();
    if (!row) throw new AppError("not_found", "Resource not found.", 404);
    if (row.fileId) await tx.delete(t.files).where(eq(t.files.id, row.fileId));
    await tx.execute(sql`update lessons set resource_ids = array_remove(resource_ids, ${id}) where ${id} = any(resource_ids)`);
    await recordAudit(tx, { actorId: actor.id, action: "resource.deleted", entity: `Resource ${row.title}`, detail: "Deleted" });
  });
}

// ---- Certificates (FR-ADM-13, FR-CERT-05) ----

async function certificateFor(tx: Db, id: string) {
  const [c] = await tx.select().from(t.certificates).where(eq(t.certificates.id, id)).for("update").limit(1);
  if (!c) throw new AppError("not_found", "Certificate not found.", 404);
  return c;
}

export async function revokeCertificate(db: Db, actor: Actor, id: string, reason: string) {
  checkReason(reason);
  await db.transaction(async (tx) => {
    const c = await certificateFor(tx, id);
    if (c.status === "revoked") throw new AppError("already", "This certificate is already revoked.", 409);
    await tx.update(t.certificates).set({ status: "revoked", revokedReason: reason.trim().slice(0, 500) }).where(eq(t.certificates.id, id));
    await recordAudit(tx, { actorId: actor.id, action: "certificate.revoked", entity: `Certificate ${c.certificateNo}`, detail: reason.trim() });
  });
}

/** One valid certificate per course and learner is enforced by the database, so a reissued one blocks reinstating the old. */
export async function reinstateCertificate(db: Db, actor: Actor, id: string) {
  await db.transaction(async (tx) => {
    const c = await certificateFor(tx, id);
    if (c.status === "valid") throw new AppError("already", "This certificate is already valid.", 409);
    if (c.courseId && (await tx.select({ id: t.certificates.id }).from(t.certificates).where(and(eq(t.certificates.userId, c.userId), eq(t.certificates.courseId, c.courseId), eq(t.certificates.status, "valid")))).length) throw new AppError("has_valid", "The learner already has a valid certificate for this course.", 409);
    await tx.update(t.certificates).set({ status: "valid", revokedReason: null }).where(eq(t.certificates.id, id));
    await recordAudit(tx, { actorId: actor.id, action: "certificate.reinstated", entity: `Certificate ${c.certificateNo}`, detail: "Reinstated" });
  });
}

export async function decideNameChange(db: Db, actor: Actor, id: string, approve: boolean) {
  await db.transaction(async (tx) => {
    const c = await certificateFor(tx, id);
    const nc = c.nameCorrection as { requestedName: string; status: string; requestedAt: string } | null;
    if (nc?.status !== "pending") throw new AppError("not_pending", "There is no name correction waiting on this certificate.", 409);
    await tx.update(t.certificates).set({ nameCorrection: { ...nc, status: approve ? "approved" : "rejected" }, ...(approve ? { recipientName: nc.requestedName } : {}) }).where(eq(t.certificates.id, id));
    await notifyUser(tx, c.userId, "learning", approve ? "Name on your certificate corrected" : "Name correction not approved", `${c.title} (${c.certificateNo})`, "/certificates");
    await recordAudit(tx, { actorId: actor.id, action: "certificate.name_decision", entity: `Certificate ${c.certificateNo}`, detail: approve ? `Approved: ${nc.requestedName}` : "Rejected" });
  });
}

export async function pendingNameChanges(db: Db) {
  const rows = await db.select({ c: t.certificates, name: t.users.fullName }).from(t.certificates).innerJoin(t.users, eq(t.users.id, t.certificates.userId)).where(sql`${t.certificates.nameCorrection}->>'status' = 'pending'`).limit(200);
  return rows.map((r) => ({ id: r.c.id, certificateNo: r.c.certificateNo, userId: r.c.userId, learnerName: r.name, recipientName: r.c.recipientName, requestedName: (r.c.nameCorrection as { requestedName: string }).requestedName }));
}
