import { isEnrolmentLive, membershipOf } from "../selectors";
import { mutate, store } from "../store";
import type { AppState, Doubt, DoubtCategory, User } from "../types";
import { AppError, delay, nowIso, uid } from "./base";

/** Out-of-scope (general) questions per calendar month by plan (FR-SUP-08). Questions inside a course you own are unlimited. */
export const DOUBT_QUOTA = { none: 3, basic: 5, pro: 15, premium: 50 } as const;
/** Answer targets in hours by plan (FR-SUP-04). */
export const DOUBT_SLA_HOURS = { none: 48, basic: 48, pro: 24, premium: 24 } as const;
export type PlanTier = keyof typeof DOUBT_QUOTA;

export function planTier(state: AppState, userId: string | undefined, now: Date): PlanTier {
  const sub = membershipOf(state.subscriptions, userId, now);
  const code = state.plans.find((p) => p.id === sub?.planId)?.code;
  return code ?? "none";
}

const istMonth = (iso: string | Date) => new Date(new Date(iso).getTime() + 5.5 * 3600e3).toISOString().slice(0, 7);

export function generalDoubtsThisMonth(state: AppState, userId: string, now: Date): number {
  return state.doubts.filter((d) => d.userId === userId && !d.courseId && istMonth(d.createdAt) === istMonth(now)).length;
}

export interface UploadedFile {
  name: string;
  size: number;
}
const ALLOWED = /\.(png|jpe?g|gif|pdf|docx?|xlsx?|csv|sav|spv|txt)$/i;
export const MAX_ATTACHMENTS = 3;
export const MAX_FILE_MB = 10;

export function checkFiles(files: UploadedFile[]): string | null {
  if (files.length > MAX_ATTACHMENTS) return `Attach at most ${MAX_ATTACHMENTS} files.`;
  for (const f of files) {
    if (!ALLOWED.test(f.name)) return `“${f.name}” is not allowed. Use an image, PDF, Word, Excel, CSV or SPSS file.`;
    if (f.size > MAX_FILE_MB * 1024 * 1024) return `“${f.name}” is larger than ${MAX_FILE_MB} MB.`;
  }
  return null;
}

function me(): User {
  const s = store.getState();
  const user = s.users.find((u) => u.id === s.sessionUserId);
  if (!user) throw new AppError("unauthenticated", "Log in to continue.", 401);
  return user;
}

export interface NewDoubt {
  courseId?: string;
  lessonId?: string;
  title?: string;
  category?: DoubtCategory;
  text: string;
  files?: UploadedFile[];
}

/** Post a doubt from a lesson, a course or the support page (FR-SUP-01). General questions count against the monthly quota. */
export async function postDoubt(input: NewDoubt): Promise<Doubt> {
  await delay(200);
  const user = me();
  const state = store.getState();
  const now = new Date();
  const text = input.text.trim();
  if (text.length < 10) throw new AppError("too_short", "Describe your doubt in a sentence or two (10 characters).", 422);
  if (input.courseId) {
    const ok = state.enrolments.some((e) => e.userId === user.id && e.courseId === input.courseId && isEnrolmentLive(e, now));
    if (!ok) throw new AppError("no_access", "You don't have access to this course.", 403);
  } else {
    if ((input.title?.trim().length ?? 0) < 5) throw new AppError("title_required", "Give your question a short title (5 characters or more).", 422);
    const tier = planTier(state, user.id, now);
    if (generalDoubtsThisMonth(state, user.id, now) >= DOUBT_QUOTA[tier]) throw new AppError("quota_reached", `You have used all ${DOUBT_QUOTA[tier]} general questions for this month. Questions about a course you own are still unlimited.`, 429);
  }
  const fileProblem = checkFiles(input.files ?? []);
  if (fileProblem) throw new AppError("bad_file", fileProblem, 422);
  const doubt: Doubt = {
    id: uid("d"), userId: user.id, courseId: input.courseId, lessonId: input.lessonId, title: input.title?.trim() || text.slice(0, 70), category: input.category ?? (input.courseId ? "course" : "other"),
    text, attachments: (input.files ?? []).map((f) => f.name), status: "open", createdAt: nowIso(), replies: [],
  };
  mutate((d) => {
    d.doubts.unshift(doubt);
  });
  return doubt;
}

export async function replyToDoubt(doubtId: string, text: string): Promise<void> {
  await delay(150);
  const user = me();
  if (text.trim().length < 2) throw new AppError("too_short", "Write a reply.", 422);
  mutate((d) => {
    const doubt = d.doubts.find((x) => x.id === doubtId && x.userId === user.id);
    if (!doubt) return;
    doubt.replies.push({ id: uid("r"), by: user.id, byName: user.fullName, role: "learner", text: text.trim(), createdAt: nowIso() });
    if (doubt.status === "resolved" || doubt.status === "answered") doubt.status = "reopened";
  });
}

export async function resolveDoubt(doubtId: string): Promise<void> {
  await delay(120);
  const user = me();
  mutate((d) => {
    const doubt = d.doubts.find((x) => x.id === doubtId && x.userId === user.id);
    if (doubt) doubt.status = "resolved";
  });
}

/** Rate the answer: helpful or not (FR-SUP-05). A "not helpful" rating reopens the doubt. */
export async function rateDoubt(doubtId: string, rating: "helpful" | "not_helpful"): Promise<void> {
  await delay(120);
  const user = me();
  mutate((d) => {
    const doubt = d.doubts.find((x) => x.id === doubtId && x.userId === user.id);
    if (!doubt || !doubt.replies.some((r) => r.role === "staff")) return;
    doubt.rating = rating;
    if (rating === "helpful") doubt.status = "resolved";
    else doubt.status = "reopened";
  });
}

/** An instructor or support reply. The studio inbox (round 6) uses this; for now the doubt page has a prototype control. */
export async function staffReplyDoubt(doubtId: string, staffId: string, text: string): Promise<void> {
  await delay(200);
  mutate((d) => {
    const doubt = d.doubts.find((x) => x.id === doubtId);
    const staff = d.users.find((u) => u.id === staffId);
    if (!doubt || !staff) return;
    doubt.replies.push({ id: uid("r"), by: staff.id, byName: staff.fullName, role: "staff", text: text.trim(), createdAt: nowIso() });
    doubt.status = "answered";
    doubt.rating = undefined;
    d.notifications.unshift({ id: uid("n"), userId: doubt.userId, category: "support", title: "Your doubt was answered", body: doubt.title ?? doubt.text.slice(0, 60), href: `/doubts/${doubt.id}`, createdAt: nowIso(), read: false });
  });
}

/** Staff take a doubt into work ("in progress") so others see it is handled. */
export async function staffTakeDoubt(doubtId: string): Promise<void> {
  await delay(100);
  mutate((d) => {
    const doubt = d.doubts.find((x) => x.id === doubtId);
    if (doubt && (doubt.status === "open" || doubt.status === "reopened")) doubt.status = "in_progress";
  });
}
