import { eq, inArray, sql } from "drizzle-orm";

import { createSeedState } from "~/data/seed";
import type { Db } from "./db/client";
import * as t from "./db/schema";
import { defaultNotifPrefs } from "./auth/service";

/** One strong self-paced course per PhD stage, from the prototype's catalogue. */
export const MASTER_COURSE_IDS = ["c02", "c05", "c08", "c11", "c12", "c18", "c20"];

export interface Instructor { name: string; email: string }

/**
 * Loads chosen prototype courses into a real database as published courses taught by one real instructor (created if
 * needed, with no password: they set one with "Forgot password"). Honest numbers: no ratings, reviews, learners,
 * "bestseller" badges or invented discounts; they start as "New". Courses whose id or slug already exists are skipped,
 * so it is safe to run again and never overwrites edits.
 */
export async function seedMasterCourses(db: Db, instructor: Instructor, courseIds = MASTER_COURSE_IDS, now = new Date()) {
  const state = createSeedState();
  const chosen = state.courses.filter((c) => courseIds.includes(c.id));
  const email = instructor.email.trim().toLowerCase();

  return db.transaction(async (tx) => {
    let [user] = await tx.select().from(t.users).where(sql`lower(${t.users.email}) = ${email}`).limit(1);
    if (!user) {
      [user] = await tx.insert(t.users).values({ email, fullName: instructor.name, roles: ["learner", "instructor"], onboarded: true, notifPrefs: defaultNotifPrefs(), createdAt: now }).returning();
    } else if (!user.roles.includes("instructor")) {
      [user] = await tx.update(t.users).set({ roles: [...user.roles, "instructor"] }).where(eq(t.users.id, user.id)).returning();
    }
    await tx.insert(t.instructorProfiles).values({ userId: user.id, headline: "Instructor, ShodhCoach", bio: `${instructor.name} teaches research methods and academic writing for PhD scholars at ShodhCoach.`, credentials: [] }).onConflictDoNothing();

    const existing = chosen.length ? await tx.select({ id: t.courses.id, slug: t.courses.slug }).from(t.courses).where(sql`${t.courses.id} in ${chosen.map((c) => c.id)} or ${t.courses.slug} in ${chosen.map((c) => c.slug)}`) : [];
    const taken = new Set(existing.flatMap((r) => [r.id, r.slug]));
    const fresh = chosen.filter((c) => !taken.has(c.id) && !taken.has(c.slug));
    if (!fresh.length) return { instructorId: user.id, added: [] as string[], skipped: chosen.map((c) => c.slug) };

    await tx.insert(t.courses).values(fresh.map((x) => ({
      id: x.id, slug: x.slug, title: x.title, subtitle: x.subtitle, description: x.description, outcomes: x.outcomes, audience: x.audience, prerequisites: x.prerequisites, faqs: x.faqs, type: x.type, level: x.level,
      language: x.language, stageId: x.stageId, categoryId: x.categoryId, tools: x.tools, pricePaise: x.pricePaise, compareAtPaise: null, saleEndsAt: null, gstRateBp: x.gstRateBp,
      accessDays: x.accessDays, status: "published" as const, publishedAt: now, rating: "0", ratingCount: 0, enrolmentCount: 0, hue: x.hue, badges: ["new"], cohort: null,
      sequential: !!x.sequential, seoTitle: x.seoTitle ?? null, seoDescription: x.seoDescription ?? null, reviewNote: null, createdAt: now,
    })));
    await tx.insert(t.courseInstructors).values(fresh.map((c) => ({ courseId: c.id, userId: user.id, position: 0 })));
    await tx.insert(t.sections).values(fresh.flatMap((c) => c.sections.map((s, position) => ({ id: s.id, courseId: c.id, title: s.title, position }))));
    await tx.insert(t.lessons).values(fresh.flatMap((c) => c.sections.flatMap((s) => s.lessons.map((l, position) => ({
      id: l.id, sectionId: s.id, courseId: c.id, title: l.title, type: l.type, durationMin: l.durationMin, isPreview: l.isPreview, dripDays: l.dripDays ?? null, body: l.body ?? null, url: l.url ?? null,
      quizId: l.quizId ?? null, assignmentId: l.assignmentId ?? null, liveSessionId: null, resourceIds: [], videoName: l.videoName ?? null, position,
    })))));
    const ids = fresh.map((c) => c.id);
    const quizzes = state.quizzes.filter((q) => ids.includes(q.courseId));
    const assignments = state.assignments.filter((a) => ids.includes(a.courseId));
    if (quizzes.length) await tx.insert(t.quizzes).values(quizzes);
    if (assignments.length) await tx.insert(t.assignments).values(assignments);
    return { instructorId: user.id, added: fresh.map((c) => c.slug), skipped: chosen.filter((c) => !fresh.includes(c)).map((c) => c.slug) };
  });
}

/** For tests and checks: the seeded courses with their lesson counts. */
export async function seededSummary(db: Db, courseIds = MASTER_COURSE_IDS) {
  return db.select({ id: t.courses.id, status: t.courses.status, lessons: sql<number>`(select count(*)::int from lessons l where l.course_id = "courses"."id")` }).from(t.courses).where(inArray(t.courses.id, courseIds));
}
