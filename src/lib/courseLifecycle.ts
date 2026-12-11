import { AppError } from "./errors";
import type { Course } from "./types";

/*
 * The course lifecycle, in one place. The demo services (in the browser), the backend and the screens all use it,
 * so a button is only shown when the action would be allowed.
 *
 *   Draft ──submit──▶ In review ──approve──▶ Live ◀──publish── Unlisted
 *     ▲  ◀──withdraw/reject──┘                 │ ──unpublish──▶ ┘
 *     │                                        ▼
 *     └──────────────restore────────────── Archived ◀──archive── (any)
 *
 * Managers (course.manage) publish straight from Draft. Instructors submit for review.
 */

export type CourseStatus = Course["status"];
export type CourseAction = "submit" | "withdraw" | "approve" | "reject" | "publish" | "unpublish" | "archive" | "restore";
export const COURSE_ACTIONS: CourseAction[] = ["submit", "withdraw", "approve", "reject", "publish", "unpublish", "archive", "restore"];

export interface Who { manage: boolean; team: boolean }

/** Where each action may start from, who may do it, and where it leads. */
const RULES: Record<CourseAction, { from: CourseStatus[]; to: CourseStatus; manager: boolean; ready: boolean }> = {
  submit: { from: ["draft"], to: "in_review", manager: false, ready: true },
  withdraw: { from: ["in_review"], to: "draft", manager: false, ready: false },
  approve: { from: ["in_review"], to: "published", manager: true, ready: true },
  reject: { from: ["in_review"], to: "draft", manager: true, ready: false },
  publish: { from: ["draft", "unlisted"], to: "published", manager: true, ready: true },
  unpublish: { from: ["published"], to: "unlisted", manager: true, ready: false },
  archive: { from: ["draft", "in_review", "published", "unlisted"], to: "archived", manager: true, ready: false },
  restore: { from: ["archived"], to: "draft", manager: true, ready: false },
};

export const nextStatus = (action: CourseAction): CourseStatus => RULES[action].to;
export const needsReadiness = (action: CourseAction) => RULES[action].ready;

/** True when `who` may take `action` on a course in `status` (readiness is checked separately). */
export function mayDo(status: CourseStatus, action: CourseAction, who: Who): boolean {
  const r = RULES[action];
  if (!r.from.includes(status)) return false;
  if (r.manager) return who.manage;
  if (action === "submit" && who.manage) return false; // managers publish directly
  return who.team || who.manage;
}

const BAD_STATE: Record<CourseAction, string> = {
  submit: "Only a draft can be submitted for review.",
  withdraw: "Only a course in review can be taken back.",
  approve: "Only a course in review can be approved.",
  reject: "Only a course in review can be sent back.",
  publish: "Only a draft or unlisted course can be published.",
  unpublish: "Only a live course can be unlisted.",
  archive: "This course is already archived.",
  restore: "Only an archived course can be restored.",
};

/** Throws the error the user should see when the action is not allowed. `problems` are the readiness problems, if any. */
export function checkCourseAction(status: CourseStatus, action: CourseAction, who: Who, opts: { note?: string; problems?: string[] } = {}) {
  const r = RULES[action];
  if (r.manager && !who.manage) throw new AppError("forbidden", "A content manager does this.", 403);
  if (!r.manager && !who.team && !who.manage) throw new AppError("forbidden", "You can only change your own courses.", 403);
  if (!r.from.includes(status)) throw new AppError("bad_state", BAD_STATE[action], 409);
  if (action === "reject" && (opts.note?.trim().length ?? 0) < 5) throw new AppError("note_required", "Tell the instructor what to fix (5 characters or more).", 422);
  if (r.ready && opts.problems?.length) throw new AppError("not_ready", `Not ready yet: ${opts.problems[0]}`, 422);
}

/** A draft or archived course with no learners, sales, certificates or bundles can be deleted for good. */
export function checkCourseDelete(status: CourseStatus, who: Who, uses: { enrolments: number; orders: number; certificates: number; bundles: number }) {
  if (!who.team && !who.manage) throw new AppError("forbidden", "You can only delete your own courses.", 403);
  if (status === "archived" ? !who.manage : status !== "draft") throw new AppError("bad_state", who.manage ? "Only a draft or archived course can be deleted. Archive it first." : "Only a draft can be deleted.", 409);
  if (uses.enrolments || uses.orders || uses.certificates) throw new AppError("in_use", "Learners have joined or bought this course, so it can only be archived.", 409);
  if (uses.bundles) throw new AppError("in_use", "This course is in a bundle. Remove it from the bundle first.", 409);
}

/** The words the screens use for each status. */
export const STATUS_TEXT: Record<CourseStatus, { label: string; help: string }> = {
  draft: { label: "Draft", help: "Only the course team can see it." },
  in_review: { label: "In review", help: "Waiting for a content manager to approve it." },
  published: { label: "Live", help: "In the catalogue and search, open for enrolment." },
  unlisted: { label: "Unlisted", help: "Not in the catalogue or search. People with the link can still see and buy it. Enrolled learners keep access." },
  archived: { label: "Archived", help: "Closed to new learners. Enrolled learners keep access." },
};
