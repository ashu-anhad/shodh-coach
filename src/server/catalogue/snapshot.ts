import { asc, eq, inArray, ne, or } from "drizzle-orm";

import { DEFAULT_SETTINGS, DEFAULT_SITE_CONTENT } from "~/data/admin";
import type { AppState, Course, LiveSession, NotifPrefs, User } from "~/lib/types";
import type { Db } from "../db/client";
import * as t from "../db/schema";
import { busyFor, toMentor } from "../live/mentoring";

/** What any visitor may see. It has no emails, no join or meeting links, no drafts, no quiz answers, no private settings, and mentors' booked times without names. */
export type PublicSnapshot = Pick<AppState, "stages" | "categories" | "courses" | "bundles" | "sessions" | "resources" | "testimonials" | "helpArticles" | "plans" | "mentors" | "instructors" | "users" | "reviews" | "siteContent" | "mentorBusy"> & {
  settings: Pick<AppState["settings"], "branding" | "maintenance"> & { tax: Pick<AppState["settings"]["tax"], "gstin" | "stateCode" | "defaultRateBp"> };
};

const iso = (d: Date | null | undefined) => d?.toISOString();
const emptyPrefs = {} as NotifPrefs;

/** A person as a visitor sees them: name only. */
function publicUser(u: typeof t.users.$inferSelect): User {
  return { id: u.id, email: "", password: "", fullName: u.fullName, avatarUrl: u.avatarUrl ?? undefined, roles: u.roles.filter((r) => r === "instructor" || r === "mentor" || r === "ta"), status: "active", emailVerified: true, onboarded: true, policiesAccepted: true, marketingOptIn: false, createdAt: u.createdAt.toISOString(), notifPrefs: emptyPrefs };
}

/** Turns course rows into full courses: instructors, sections and lessons in order. Used by the public data and by the studio. */
/**
 * Courses with their sections and lessons. `withVideo` adds each lesson's YouTube id: only for the studio (course editors).
 * The public catalogue and a learner's data never carry it; viewers get it from /playback after the access check.
 */
export async function assembleCourses(db: Db, courseRows: (typeof t.courses.$inferSelect)[], { withVideo = false } = {}): Promise<Course[]> {
  const ids = courseRows.map((c) => c.id);
  const [instrRows, sectionRows, lessonRows] = ids.length
    ? await Promise.all([
        db.select().from(t.courseInstructors).where(inArray(t.courseInstructors.courseId, ids)).orderBy(asc(t.courseInstructors.position)),
        db.select().from(t.sections).where(inArray(t.sections.courseId, ids)).orderBy(asc(t.sections.position)),
        db.select().from(t.lessons).where(inArray(t.lessons.courseId, ids)).orderBy(asc(t.lessons.position)),
      ])
    : [[], [], []];
  return courseRows.map((c) => ({
    id: c.id, slug: c.slug, title: c.title, subtitle: c.subtitle, description: c.description, outcomes: c.outcomes as string[], audience: c.audience as string[], prerequisites: c.prerequisites as string[],
    faqs: c.faqs as Course["faqs"], type: c.type, level: c.level, language: c.language, stageId: c.stageId ?? 0, categoryId: c.categoryId ?? "", tools: c.tools, instructorIds: instrRows.filter((i) => i.courseId === c.id).map((i) => i.userId),
    pricePaise: c.pricePaise, compareAtPaise: c.compareAtPaise ?? undefined, saleEndsAt: iso(c.saleEndsAt), gstRateBp: c.gstRateBp, accessDays: c.accessDays, status: c.status, publishedAt: iso(c.publishedAt) ?? c.createdAt.toISOString(),
    rating: Number(c.rating), ratingCount: c.ratingCount, enrolmentCount: c.enrolmentCount, hue: c.hue, badges: c.badges as Course["badges"], cohort: (c.cohort as Course["cohort"]) ?? undefined, sequential: c.sequential || undefined,
    seoTitle: c.seoTitle ?? undefined, seoDescription: c.seoDescription ?? undefined, reviewNote: c.reviewNote ?? undefined,
    sections: sectionRows.filter((s) => s.courseId === c.id).map((s) => ({
      id: s.id, title: s.title,
      lessons: lessonRows.filter((l) => l.sectionId === s.id).map((l) => ({
        id: l.id, title: l.title, type: l.type, durationMin: l.durationMin, isPreview: l.isPreview, dripDays: l.dripDays ?? undefined, body: l.body ?? undefined, url: l.url ?? undefined,
        quizId: l.quizId ?? undefined, assignmentId: l.assignmentId ?? undefined, liveSessionId: l.liveSessionId ?? undefined, resourceIds: l.resourceIds.length ? l.resourceIds : undefined, fileName: l.fileName ?? undefined,
        ...(withVideo && l.youtubeId ? { youtubeId: l.youtubeId } : {}),
      })),
    })),
  }));
}

export async function buildPublicSnapshot(db: Db, now = new Date()): Promise<PublicSnapshot> {
  const courseRows = await db.select().from(t.courses).where(eq(t.courses.status, "published")).orderBy(asc(t.courses.createdAt), asc(t.courses.id));
  const ids = courseRows.map((c) => c.id);
  // An internal review note is never public, and lesson text and links are only for preview lessons; enrolled learners get the rest from /api/me/learning.
  const courses = (await assembleCourses(db, courseRows)).map(({ reviewNote: _note, ...c }) => {
    void _note;
    return { ...c, sections: c.sections.map((s) => ({ ...s, lessons: s.lessons.map((l) => (l.isPreview ? l : { ...l, body: undefined, url: undefined })) })) } as Course;
  });
  const instrRows = ids.length ? await db.select().from(t.courseInstructors).where(inArray(t.courseInstructors.courseId, ids)) : [];

  const bundleRows = await db.select().from(t.bundles).where(eq(t.bundles.status, "published"));
  const bundleLinks = bundleRows.length ? await db.select().from(t.bundleCourses).where(inArray(t.bundleCourses.bundleId, bundleRows.map((b) => b.id))).orderBy(asc(t.bundleCourses.position)) : [];
  const published = new Set(ids);
  const bundles = bundleRows.map((b) => ({
    id: b.id, slug: b.slug, title: b.title, subtitle: b.subtitle, description: b.description, type: b.type as "stage" | "tool" | "journey", stageId: b.stageId ?? undefined,
    courseIds: bundleLinks.filter((l) => l.bundleId === b.id && published.has(l.courseId)).map((l) => l.courseId), extras: b.extras, pricePaise: b.pricePaise, isLearningPath: b.isLearningPath, status: "published" as const, hue: b.hue,
  }));

  const sessionRows = await db.select().from(t.liveSessions).where(ne(t.liveSessions.status, "cancelled")).orderBy(asc(t.liveSessions.startsAt));
  const sessions: LiveSession[] = sessionRows.map((s) => ({
    id: s.id, slug: s.slug, title: s.title, description: s.description, type: s.type as LiveSession["type"], startsAt: s.startsAt.toISOString(), durationMin: s.durationMin, hostIds: s.hostIds,
    capacity: s.capacity ?? undefined, registered: s.registered, access: s.access, courseId: s.courseId ?? undefined, stageId: s.stageId ?? undefined, pricePaise: s.pricePaise ?? undefined,
    joinUrl: "", // the join link is only for people who may attend; it is never in the public data
    status: s.status as LiveSession["status"], recordingAvailable: s.recordingAvailable || undefined, materials: s.materials as LiveSession["materials"],
    hasStream: s.youtubeId ? true : undefined, // whether there is a YouTube stream; the id itself is never public
  }));

  const mentorRows = await db.select().from(t.mentors);
  const mentorBusy = await busyFor(db, null, now);
  const profileRows = await db.select().from(t.instructorProfiles);
  const peopleIds = new Set<string>([...instrRows.map((i) => i.userId), ...mentorRows.map((m) => m.userId), ...profileRows.map((p) => p.userId), ...sessions.flatMap((s) => s.hostIds)]);
  const people = peopleIds.size ? await db.select().from(t.users).where(inArray(t.users.id, [...peopleIds])) : [];

  const [stages, categories, resources, testimonials, help, plans, reviewRows, settingRows] = await Promise.all([
    db.select().from(t.stages).orderBy(asc(t.stages.id)),
    db.select().from(t.categories),
    db.select().from(t.resources),
    db.select().from(t.testimonials).where(eq(t.testimonials.featured, true)),
    db.select().from(t.helpArticles),
    db.select().from(t.plans).orderBy(asc(t.plans.monthlyPaise)),
    ids.length ? db.select().from(t.reviews).where(inArray(t.reviews.courseId, ids)) : Promise.resolve([]),
    db.select().from(t.appSettings).where(or(eq(t.appSettings.key, "settings"), eq(t.appSettings.key, "site_content"))),
  ]);
  const setting = (k: string) => settingRows.find((r) => r.key === k)?.value as Record<string, unknown> | undefined;
  const content = { ...DEFAULT_SITE_CONTENT, ...(setting("site_content") ?? {}) } as AppState["siteContent"];
  const site = { ...DEFAULT_SETTINGS, ...(setting("settings") ?? {}) } as AppState["settings"];

  return {
    stages: stages.map((s) => ({ id: s.id, slug: s.slug, title: s.title, summary: s.summary, outcomes: s.outcomes as string[] })),
    categories, courses, bundles, sessions,
    resources: resources.map((r) => ({ id: r.id, title: r.title, description: r.description, kind: r.kind as never, stageId: r.stageId ?? 0, discipline: r.discipline, access: r.access as never, courseId: r.courseId ?? undefined, sizeKb: r.sizeKb, format: r.format, downloads: r.downloads })),
    testimonials: testimonials.filter((x) => x.consent).map((x) => ({ id: x.id, name: x.name, roleLine: x.roleLine, quote: x.quote, courseId: x.courseId ?? undefined, featured: true, consent: true })),
    helpArticles: help.map((a) => ({ id: a.id, slug: a.slug, category: a.category, title: a.title, body: a.body, helpful: a.helpful })),
    plans: plans.map((p) => ({ id: p.id, code: p.code as never, name: p.name, tagline: p.tagline, monthlyPaise: p.monthlyPaise, annualPaise: p.annualPaise, features: p.features as string[], highlight: p.highlight || undefined, includesAllCourses: p.includesAllCourses, liveAccess: p.liveAccess, discountPct: p.discountPct })),
    mentors: mentorRows.map((m) => toMentor(m)),
    mentorBusy,
    instructors: profileRows.map((p) => ({ userId: p.userId, headline: p.headline, bio: p.bio, credentials: p.credentials as string[], isLead: p.isLead || undefined })),
    users: people.map(publicUser),
    reviews: reviewRows.filter((r) => r.status === "visible").map((r) => ({ id: r.id, courseId: r.courseId, authorName: r.authorName, rating: r.rating, text: r.text, createdAt: r.createdAt.toISOString(), reply: (r.reply as never) ?? undefined, status: "visible" as const })),
    siteContent: { ...content, pages: content.pages.filter((p) => p.published) },
    // The seller's GSTIN and state are printed on every invoice; the checkout needs them to show GST (or none) before login.
    settings: { branding: site.branding, maintenance: site.maintenance, tax: { gstin: site.tax.gstin, stateCode: site.tax.stateCode, defaultRateBp: site.tax.defaultRateBp } },
  };
}
