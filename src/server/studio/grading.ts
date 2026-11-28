import { and, eq, inArray } from "drizzle-orm";

import { AppError } from "~/lib/errors";
import { rubricGrade, RUBRIC_MAX } from "~/lib/studio";
import type { Assignment, Enrolment, Submission, User } from "~/lib/types";
import { recordAudit } from "../audit";
import type { Db } from "../db/client";
import * as t from "../db/schema";
import { mayGrade, toAssignment, toSubmission } from "../learning/service";
import { editable, type Actor } from "./courses";

/** The courses whose work this person grades: all of them for managers and teaching assistants, otherwise the ones they teach. */
async function gradableCourseIds(db: Db, actor: Actor): Promise<string[]> {
  if (!actor.permissions.has("assignment.grade")) throw new AppError("forbidden", "You don't have permission to do this.", 403);
  if (actor.permissions.has("course.manage") || !actor.permissions.has("course.manage_own")) return (await db.select({ id: t.courses.id }).from(t.courses)).map((r) => r.id);
  return (await db.select({ id: t.courseInstructors.courseId }).from(t.courseInstructors).where(eq(t.courseInstructors.userId, actor.id))).map((r) => r.id);
}

/** Grading queue and gradebook data: submissions, assignments, enrolments and learner names (no emails) for those courses. */
export async function gradingData(db: Db, actor: Actor): Promise<{ submissions: Submission[]; assignments: Assignment[]; enrolments: Enrolment[]; users: User[] }> {
  const ids = await gradableCourseIds(db, actor);
  if (!ids.length) return { submissions: [], assignments: [], enrolments: [], users: [] };
  const [subs, assignments, enrols] = await Promise.all([
    db.select().from(t.submissions).where(inArray(t.submissions.courseId, ids)),
    db.select().from(t.assignments).where(inArray(t.assignments.courseId, ids)),
    db.select({ id: t.enrolments.id, userId: t.enrolments.userId, courseId: t.enrolments.courseId, status: t.enrolments.status, source: t.enrolments.source, startsAt: t.enrolments.startsAt }).from(t.enrolments).where(and(inArray(t.enrolments.courseId, ids), eq(t.enrolments.status, "active"))),
  ]);
  const people = [...new Set([...subs.map((s) => s.userId), ...enrols.map((e) => e.userId)])];
  const rows = people.length ? await db.select({ id: t.users.id, fullName: t.users.fullName, createdAt: t.users.createdAt }).from(t.users).where(inArray(t.users.id, people)) : [];
  return {
    submissions: subs.map(toSubmission),
    assignments: assignments.map(toAssignment),
    enrolments: enrols.map((e) => ({ id: e.id, userId: e.userId, courseId: e.courseId, source: e.source as Enrolment["source"], startsAt: e.startsAt.toISOString(), expiresAt: null, status: "active" })),
    users: rows.map((u) => ({ id: u.id, email: "", password: "", fullName: u.fullName, roles: ["learner"], status: "active", emailVerified: true, onboarded: true, policiesAccepted: true, marketingOptIn: false, createdAt: u.createdAt.toISOString(), notifPrefs: {} as User["notifPrefs"] })),
  };
}

/** Grade with the rubric, or ask for a revision (FR-ASM-05). The learner is notified. */
export async function gradeSubmission(db: Db, actor: Actor, submissionId: string, input: { scores: number[]; feedback: string; outcome: "graded" | "revision" }, now = new Date()) {
  const [sub] = await db.select().from(t.submissions).where(eq(t.submissions.id, submissionId)).limit(1);
  if (!sub) throw new AppError("not_found", "Submission not found.", 404);
  if (!(await mayGrade(db, actor, sub.courseId))) throw new AppError("forbidden", "This isn't one of your courses.", 403);
  if (sub.status !== "submitted") throw new AppError("bad_state", "This submission is not waiting for a grade.", 409);
  const [assignment] = await db.select().from(t.assignments).where(eq(t.assignments.id, sub.assignmentId)).limit(1);
  const rubric = (assignment?.rubric as string[] | undefined) ?? [];
  if (input.scores.length !== rubric.length || input.scores.some((n) => !Number.isInteger(n) || n < 0 || n > RUBRIC_MAX)) throw new AppError("scores", `Score every criterion from 0 to ${RUBRIC_MAX}.`, 422);
  const feedback = input.feedback.trim();
  if (feedback.length < 10) throw new AppError("feedback", "Write feedback of at least 10 characters.", 422);
  const [course] = await db.select({ slug: t.courses.slug }).from(t.courses).where(eq(t.courses.id, sub.courseId)).limit(1);
  await db.transaction(async (tx) => {
    await tx.update(t.submissions).set({ status: input.outcome, grade: rubricGrade(input.scores), feedback, gradedAt: now }).where(eq(t.submissions.id, submissionId));
    await tx.insert(t.notifications).values({ userId: sub.userId, category: "learning", title: input.outcome === "graded" ? "Your assignment was graded" : "Please revise your assignment", body: assignment?.title ?? "", href: `/learn/${course?.slug}/${assignment?.lessonId}` });
    await recordAudit(tx, { actorId: actor.id, action: `submission.${input.outcome}`, entity: `Submission ${submissionId}`, detail: assignment?.title ?? "" });
  });
}

/** A course announcement, shown in the player and sent as a notification to every learner enrolled now (FR-INS-14). */
export async function postAnnouncement(db: Db, actor: Actor, input: { courseId: string; title: string; body: string }) {
  const course = await editable(db, actor, input.courseId);
  const title = input.title.trim();
  const body = input.body.trim();
  if (title.length < 3) throw new AppError("title_required", "Add a title.", 422);
  if (body.length < 10) throw new AppError("body_required", "Write the announcement (10 characters or more).", 422);
  await db.transaction(async (tx) => {
    await tx.insert(t.announcements).values({ courseId: course.id, authorId: actor.id, title, body });
    const learners = await tx.selectDistinct({ userId: t.enrolments.userId }).from(t.enrolments).where(and(eq(t.enrolments.courseId, course.id), eq(t.enrolments.status, "active")));
    if (learners.length) await tx.insert(t.notifications).values(learners.map((l) => ({ userId: l.userId, category: "learning", title: `${course.title}: ${title}`, body: body.slice(0, 100), href: `/learn/${course.slug}` })));
  });
}
