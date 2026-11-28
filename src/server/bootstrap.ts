import { PLANS } from "~/data/content";
import { ROLE_PERMISSIONS } from "~/data/roles";
import { STAGES } from "~/data/stages";
import { CATEGORIES } from "~/data/taxonomy";
import type { Db } from "./db/client";
import * as t from "./db/schema";

/**
 * The reference data a new production database needs before anyone can use it: the permissions of each role (without
 * them even a super admin can do nothing), the PhD stages (onboarding asks for one), course categories and the
 * membership plans. No people, courses or demo content (that is `seedDatabase`). Safe to run again: existing rows,
 * including ones staff have edited, are left alone.
 */
export async function bootstrapDatabase(db: Db) {
  const perms = Object.entries(ROLE_PERMISSIONS).flatMap(([role, list]) => list.map((permission) => ({ role: role as (typeof t.roleEnum.enumValues)[number], permission })));
  const counts = {
    rolePermissions: (await db.insert(t.rolePermissions).values(perms).onConflictDoNothing().returning()).length,
    stages: (await db.insert(t.stages).values(STAGES.map((s) => ({ id: s.id, slug: s.slug, title: s.title, summary: s.summary, outcomes: s.outcomes }))).onConflictDoNothing().returning()).length,
    categories: (await db.insert(t.categories).values(CATEGORIES).onConflictDoNothing().returning()).length,
    plans: (await db.insert(t.plans).values(PLANS.map((p) => ({ id: p.id, code: p.code, name: p.name, tagline: p.tagline, monthlyPaise: p.monthlyPaise, annualPaise: p.annualPaise, features: p.features, highlight: !!p.highlight, includesAllCourses: p.includesAllCourses, liveAccess: p.liveAccess, discountPct: p.discountPct }))).onConflictDoNothing().returning()).length,
  };
  return counts;
}
