import { useSyncExternalStore } from "react";

import { AppError } from "~/lib/errors";
import { mutate } from "~/lib/store";
import type { RefundItemCheck } from "~/lib/pricing";
import type { AppState, User } from "~/lib/types";

type AppSettings = AppState["settings"];

let csrf: string | null = null;
export const setCsrf = (token: string | null) => {
  csrf = token;
};

/** Calls the backend. Errors come back as the same AppError the demo services throw, so every form keeps working. */
export async function api<T = unknown>(method: string, path: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers["content-type"] = "application/json";
  if (csrf && method !== "GET") headers["x-csrf-token"] = csrf;
  let res: Response;
  try {
    res = await fetch(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), credentials: "same-origin" });
  } catch {
    throw new AppError("network", "We could not reach the server. Check your connection and try again.", 0);
  }
  const text = await res.text();
  const data = text ? JSON.parse(text) : undefined;
  if (!res.ok) throw new AppError(data?.code ?? "error", data?.message ?? "Something went wrong. Please try again.", res.status);
  return data as T;
}

// ---- Who is logged in ----

let sessionChecked = false;
const listeners = new Set<() => void>();
const subscribe = (l: () => void) => (listeners.add(l), () => void listeners.delete(l));
const markChecked = () => {
  sessionChecked = true;
  listeners.forEach((l) => l());
};

/** True once the first "who am I?" answer has arrived, so guards do not redirect to login too early. */
export const useSessionChecked = () => useSyncExternalStore(subscribe, () => sessionChecked, () => false);

/** Puts the logged-in user (or nobody) into the store the pages read from. Logging out also forgets their learning data. */
export function adoptUser(user: User | null) {
  mutate((d) => {
    if (user) {
      d.users = [user, ...d.users.filter((u) => u.id !== user.id && u.email !== user.email)];
      d.sessionUserId = user.id;
    } else {
      d.sessionUserId = null;
      if (mine) {
        d.reviews = d.reviews.filter((r) => !mine!.reviews.some((m) => m.id === r.id));
        for (const k of MINE_LISTS) (d[k] as unknown[]) = [];
        mine = null;
      }
    }
  });
}

// ---- My learning (enrolments, progress, certificates ...) ----

type MyLearning = Pick<AppState, "enrolments" | "progress" | "quizAttempts" | "submissions" | "reviews" | "certificates" | "announcements" | "quizzes" | "assignments" | "notifications" | "courses"> & {
  lessonContent: Record<string, { body?: string; url?: string }>;
};
export type RefundCheck = { items: RefundItemCheck[]; refundablePaise: number };
type MyCommerce = Pick<AppState, "orders" | "refunds" | "subscriptions"> & { refundChecks: Record<string, RefundCheck>; settings: Pick<AppSettings, "tax" | "refund"> };
type Mine = MyLearning & MyCommerce;
const MINE_LISTS = ["enrolments", "progress", "quizAttempts", "submissions", "certificates", "announcements", "notifications", "orders", "refunds", "subscriptions"] as const;
let mine: Mine | null = null;

/** What the refund policy allows for one of my orders, as the server decided it (API mode only). */
export const refundCheckFor = (orderId: string): RefundCheck | undefined => mine?.refundChecks[orderId];

/**
 * Lays the learner's own data over the catalogue: their lists, their reviews (even hidden ones), the courses they can open that
 * are not public, lesson text that the public catalogue leaves out, and quizzes without answers (a quiz the store already holds
 * with answers, from the studio or a submitted attempt, is kept).
 */
function applyMine(d: AppState) {
  if (!mine) return;
  const own = (x: { userId?: string }) => x.userId === undefined || x.userId === d.sessionUserId; // staff views (grading, finance) hold other people's rows too
  if (mine.settings) d.settings = { ...d.settings, tax: mine.settings.tax, refund: mine.settings.refund };
  for (const k of MINE_LISTS) {
    const ids = new Set((mine[k] as { id?: string }[]).map((x) => x.id));
    (d[k] as unknown[]) = [...(d[k] as { id?: string; userId?: string }[]).filter((x) => !own(x) && !(x.id && ids.has(x.id))), ...mine[k]];
  }
  d.reviews = [...mine.reviews, ...d.reviews.filter((r) => !mine!.reviews.some((m) => m.id === r.id))];
  const known = new Set(d.courses.map((c) => c.id));
  d.courses = [...d.courses, ...mine.courses.filter((c) => !known.has(c.id))];
  for (const c of d.courses) for (const s of c.sections) for (const l of s.lessons) {
    const extra = mine.lessonContent[l.id];
    if (extra) Object.assign(l, extra);
  }
  const withAnswers = new Set(d.quizzes.filter((q) => q.questions.some((x) => x.correct.length)).map((q) => q.id));
  d.quizzes = [...d.quizzes.filter((q) => withAnswers.has(q.id)), ...mine.quizzes.filter((q) => !withAnswers.has(q.id))];
  const assignmentIds = new Set(mine.assignments.map((a) => a.id));
  d.assignments = [...d.assignments.filter((a) => !assignmentIds.has(a.id)), ...mine.assignments];
}

export async function loadMine(): Promise<void> {
  const [learning, commerce] = await Promise.all([api<MyLearning>("GET", "/api/me/learning"), api<MyCommerce>("GET", "/api/me/commerce")]);
  mine = { ...learning, ...commerce };
  mutate(applyMine);
}

/** For services: take a fresh copy of my learning data that a change returned. */
export function adoptMine(data: MyLearning) {
  mine = mine ? { ...mine, ...data } : { ...data, orders: [], refunds: [], subscriptions: [], refundChecks: {}, settings: undefined as unknown as MyCommerce["settings"] };
  mutate(applyMine);
}

/** Like api(), for a multipart form (an assignment with a file). */
export async function apiForm<T = unknown>(path: string, form: FormData): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, { method: "POST", headers: csrf ? { "x-csrf-token": csrf } : {}, body: form, credentials: "same-origin" });
  } catch {
    throw new AppError("network", "We could not reach the server. Check your connection and try again.", 0);
  }
  const text = await res.text();
  const data = text ? JSON.parse(text) : undefined;
  if (!res.ok) throw new AppError(data?.code ?? "error", data?.message ?? (res.status === 413 ? "The file is too large." : "Something went wrong. Please try again."), res.status);
  return data as T;
}

export async function loadSession(): Promise<User | null> {
  try {
    const r = await api<{ user: User | null; csrfToken: string | null }>("GET", "/api/me");
    setCsrf(r.csrfToken);
    adoptUser(r.user);
    if (r.user) await loadMine().catch(() => undefined);
    return r.user;
  } catch {
    adoptUser(null);
    return null;
  } finally {
    markChecked();
  }
}

// ---- The public catalogue ----

type PublicState = "loading" | "ready" | "error";
let publicState: PublicState = "loading";
const publicListeners = new Set<() => void>();
const setPublic = (s: PublicState) => {
  publicState = s;
  publicListeners.forEach((l) => l());
};
export const usePublicState = (): PublicState => useSyncExternalStore((l) => (publicListeners.add(l), () => void publicListeners.delete(l)), () => publicState, () => "loading" as const);

/** Fetches the catalogue and puts it in the store, keeping the logged-in user in the people list. `silent` refreshes without the loading screen. */
export async function loadPublic({ silent = false } = {}): Promise<void> {
  if (!silent) setPublic("loading");
  try {
    const snap = await api<Record<string, unknown> & { users: User[]; settings: { branding: AppSettings["branding"]; maintenance: AppSettings["maintenance"] } }>("GET", "/api/public");
    mutate((d) => {
      const me = d.users.find((u) => u.id === d.sessionUserId);
      const { users, settings, ...rest } = snap;
      Object.assign(d, rest);
      d.users = [...(me ? [me] : []), ...users.filter((u) => u.id !== me?.id)];
      d.settings = { ...d.settings, ...settings };
      applyMine(d);
    });
    setPublic("ready");
  } catch {
    if (!silent) setPublic("error");
  }
}

/** Studio: the courses this user may edit (drafts included), with their quizzes and assignments, merged over the public catalogue. */
export async function loadStudio(): Promise<void> {
  const r = await api<{ courses: AppState["courses"]; quizzes: AppState["quizzes"]; assignments: AppState["assignments"] }>("GET", "/api/studio/courses");
  mutate((d) => {
    const ids = new Set(r.courses.map((c) => c.id));
    d.courses = [...r.courses, ...d.courses.filter((c) => !ids.has(c.id))];
    d.quizzes = [...r.quizzes, ...d.quizzes.filter((q) => !ids.has(q.courseId))];
    d.assignments = [...r.assignments, ...d.assignments.filter((a) => !ids.has(a.courseId))];
  });
}

/** After a studio change: refresh the catalogue quietly, then put the studio view back on top. */
export async function refreshStudio(): Promise<void> {
  await loadPublic({ silent: true });
  await loadStudio();
}

/** For services: remember the session an auth reply started, and show the user. */
export function startedSession(r: { user: User; csrfToken: string }) {
  setCsrf(r.csrfToken);
  adoptUser(r.user);
  void loadMine().catch(() => undefined);
  return r.user;
}

/** Studio grading: submissions, assignments, enrolments and learner names for the courses this person grades. */
export async function loadGrading(): Promise<void> {
  const r = await api<Pick<AppState, "submissions" | "assignments" | "enrolments" | "users">>("GET", "/api/studio/grading");
  mutate((d) => {
    const merge = <T extends { id: string }>(have: T[], add: T[]) => [...have.filter((x) => !add.some((y) => y.id === x.id)), ...add];
    d.submissions = merge(d.submissions, r.submissions);
    d.assignments = merge(d.assignments, r.assignments);
    d.enrolments = merge(d.enrolments, r.enrolments);
    d.users = [...d.users, ...r.users.filter((u) => !d.users.some((x) => x.id === u.id))];
  });
}

/** Finance screens: recent orders, refunds, memberships and their people, merged over my own data. */
export async function loadAdminCommerce(): Promise<{ flaggedPayments: { id: string; orderId: string; orderNo: string; providerPaymentId: string; status: string; amountPaise: number; createdAt: string }[] }> {
  const r = await api<Pick<AppState, "orders" | "refunds" | "subscriptions"> & { users: Pick<User, "id" | "fullName" | "email">[]; flaggedPayments: [] }>("GET", "/api/admin/commerce");
  mutate((d) => {
    const merge = <T extends { id: string }>(have: T[], add: T[]) => [...have.filter((x) => !add.some((y) => y.id === x.id)), ...add];
    d.orders = merge(d.orders, r.orders);
    d.refunds = merge(d.refunds, r.refunds);
    d.subscriptions = merge(d.subscriptions, r.subscriptions);
    const known = new Set(d.users.map((u) => u.id));
    d.users = [...d.users, ...r.users.filter((u) => !known.has(u.id)).map((u) => ({ ...u, password: "", roles: ["learner"], status: "active", emailVerified: true, onboarded: true, policiesAccepted: true, marketingOptIn: false, createdAt: "" }) as unknown as User)];
  });
  return { flaggedPayments: r.flaggedPayments };
}
