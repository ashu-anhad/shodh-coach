import { useSyncExternalStore } from "react";

import { AppError } from "~/lib/errors";
import { mutate } from "~/lib/store";
import type { RefundItemCheck } from "~/lib/pricing";
import type { AppState, LiveSession, Mentor, User } from "~/lib/types";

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

type RoleTable = Partial<AppState["rolePermissions"]>;

/**
 * Puts the logged-in user (or nobody) into the store the pages read from, with the live permissions of their roles (an admin
 * may have edited them). Logging out also forgets their learning data.
 */
export function adoptUser(user: User | null, roleTable?: RoleTable) {
  mutate((d) => {
    if (roleTable) d.rolePermissions = { ...d.rolePermissions, ...roleTable };
    if (user) {
      d.users = [user, ...d.users.filter((u) => u.id !== user.id && u.email !== user.email)];
      d.sessionUserId = user.id;
    } else {
      d.sessionUserId = null;
      overlays.clear();
      d.sessions = d.sessions.map((x) => (x.joinUrl ? { ...x, joinUrl: "" } : x));
      d.mentors = d.mentors.map(({ meetingUrl: _m, ...m }) => (void _m, m));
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
type MySupport = Pick<AppState, "registrations" | "sessionFeedback" | "bookings" | "doubts" | "tickets"> & { sessions: LiveSession[] };
type Mine = MyLearning & MyCommerce & MySupport;
const MINE_LISTS = ["enrolments", "progress", "quizAttempts", "submissions", "certificates", "announcements", "notifications", "orders", "refunds", "subscriptions", "registrations", "sessionFeedback", "bookings", "doubts", "tickets"] as const;
const NO_SUPPORT: MySupport = { registrations: [], sessionFeedback: [], bookings: [], doubts: [], tickets: [], sessions: [] };
let mine: Mine | null = null;

/**
 * Staff views (studio sessions, mentor desk, doubt inbox, support desk) laid over the store. They are kept here and laid on
 * again after every catalogue refresh, so a quiet refresh never drops a join link or someone else's doubt from an open screen.
 */
const overlays = new Map<string, (d: AppState) => void>();
const mergeById = <T extends { id: string }>(have: T[], add: T[]) => [...have.filter((x) => !add.some((y) => y.id === x.id)), ...add];
type PersonLite = Pick<User, "id" | "fullName"> & Partial<Pick<User, "email" | "roles">>;
const mergeUsers = (d: AppState, people: PersonLite[]) => {
  const known = new Set(d.users.map((u) => u.id));
  d.users = [...d.users, ...people.filter((u) => !known.has(u.id)).map((u) => ({ email: "", password: "", roles: ["learner"], status: "active", emailVerified: true, onboarded: true, policiesAccepted: true, marketingOptIn: false, createdAt: "", ...u }) as unknown as User)];
};
function overlay(key: string, apply: (d: AppState) => void) {
  overlays.set(key, apply);
  mutate(apply);
}

/** What the refund policy allows for one of my orders, as the server decided it (API mode only). */
export const refundCheckFor = (orderId: string): RefundCheck | undefined => mine?.refundChecks[orderId];

/**
 * Lays the learner's own data over the catalogue: their lists, their reviews (even hidden ones), the courses they can open that
 * are not public, lesson text that the public catalogue leaves out, and quizzes without answers (a quiz the store already holds
 * with answers, from the studio or a submitted attempt, is kept).
 */
function applyMine(d: AppState) {
  if (!mine) return;
  // Staff views (grading, finance, support) hold other people's rows too, guests' registrations included. Announcements have no owner.
  const own = (k: (typeof MINE_LISTS)[number], x: { userId?: string }) => k === "announcements" || x.userId === d.sessionUserId;
  if (mine.settings) d.settings = { ...d.settings, tax: mine.settings.tax, refund: mine.settings.refund };
  for (const k of MINE_LISTS) {
    const ids = new Set((mine[k] as { id?: string }[]).map((x) => x.id));
    (d[k] as unknown[]) = [...(d[k] as { id?: string; userId?: string }[]).filter((x) => !own(k, x) && !(x.id && ids.has(x.id))), ...mine[k]];
  }
  d.sessions = mergeById(d.sessions, mine.sessions); // my sessions carry their join links, and stay listed if cancelled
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
  const [learning, commerce, support] = await Promise.all([api<MyLearning>("GET", "/api/me/learning"), api<MyCommerce>("GET", "/api/me/commerce"), api<MySupport>("GET", "/api/me/support")]);
  mine = { ...learning, ...commerce, ...support };
  mutate(applyMine);
}

/** For services: take a fresh copy of my learning data that a change returned. */
export function adoptMine(data: MyLearning) {
  mine = mine ? { ...mine, ...data } : { ...data, ...NO_SUPPORT, orders: [], refunds: [], subscriptions: [], refundChecks: {}, settings: undefined as unknown as MyCommerce["settings"] };
  mutate(applyMine);
}

/** After a change to my sessions, bookings, doubts or tickets: fetch just that part again. */
export async function loadSupport(): Promise<void> {
  const support = await api<MySupport>("GET", "/api/me/support");
  if (!mine) return loadMine();
  mine = { ...mine, ...support };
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
    const r = await api<{ user: User | null; csrfToken: string | null; rolePermissions?: RoleTable }>("GET", "/api/me");
    setCsrf(r.csrfToken);
    adoptUser(r.user, r.rolePermissions);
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
    const snap = await api<Record<string, unknown> & { users: User[]; settings: { branding: AppSettings["branding"]; maintenance: AppSettings["maintenance"]; tax?: Partial<AppSettings["tax"]> } }>("GET", "/api/public");
    mutate((d) => {
      const me = d.users.find((u) => u.id === d.sessionUserId);
      const { users, settings, ...rest } = snap;
      Object.assign(d, rest);
      d.users = [...(me ? [me] : []), ...users.filter((u) => u.id !== me?.id)];
      d.settings = { ...d.settings, ...settings, tax: { ...d.settings.tax, ...settings.tax } };
      applyMine(d);
      overlays.forEach((apply) => apply(d));
    });
    setPublic("ready");
  } catch {
    if (!silent) setPublic("error");
  }
}

/**
 * Studio: the courses this user may edit (drafts included), with their quizzes and assignments, merged over the public
 * catalogue. It is an overlay, so a catalogue refresh never drops a draft from an open editor (which would unmount it).
 */
let studioLoaded = false;
const studioListeners = new Set<() => void>();
/** True once the studio courses (drafts and full lesson content) have been laid on; the course editor waits for it. */
export const useStudioLoaded = (): boolean => useSyncExternalStore((l) => (studioListeners.add(l), () => void studioListeners.delete(l)), () => studioLoaded, () => false);

export async function loadStudio(): Promise<void> {
  const r = await api<{ courses: AppState["courses"]; quizzes: AppState["quizzes"]; assignments: AppState["assignments"] }>("GET", "/api/studio/courses");
  overlay("studio", (d) => {
    const ids = new Set(r.courses.map((c) => c.id));
    d.courses = [...r.courses, ...d.courses.filter((c) => !ids.has(c.id))];
    d.quizzes = [...r.quizzes, ...d.quizzes.filter((q) => !ids.has(q.courseId))];
    d.assignments = [...r.assignments, ...d.assignments.filter((a) => !ids.has(a.courseId))];
  });
  if (!studioLoaded) { studioLoaded = true; studioListeners.forEach((l) => l()); }
}

/** After a studio change: the studio view first (it stays laid on top), then the catalogue quietly. */
export async function refreshStudio(): Promise<void> {
  await loadStudio();
  await loadPublic({ silent: true });
}

/** For services: remember the session an auth reply started, and show the user. */
export function startedSession(r: { user: User; csrfToken: string; rolePermissions?: RoleTable }) {
  setCsrf(r.csrfToken);
  adoptUser(r.user, r.rolePermissions);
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

// ---- Live sessions, mentoring and support desks (staff) ----

/** Studio: the sessions this person runs (all for session managers), with join links, registrations and feedback. */
export async function loadStudioLive(): Promise<void> {
  const r = await api<Pick<AppState, "sessions" | "registrations" | "sessionFeedback">>("GET", "/api/studio/live");
  overlay("live", (d) => {
    d.sessions = mergeById(d.sessions, r.sessions);
    d.registrations = mergeById(d.registrations, r.registrations);
    d.sessionFeedback = mergeById(d.sessionFeedback, r.sessionFeedback);
  });
}

/** Studio: the mentor's own bookings, their learners' names, and their profile with the meeting link. */
export async function loadMentorDesk(): Promise<void> {
  const r = await api<{ mentor: Mentor | null; bookings: AppState["bookings"]; users: PersonLite[] }>("GET", "/api/studio/mentoring");
  overlay("mentoring", (d) => {
    d.bookings = mergeById(d.bookings, r.bookings);
    if (r.mentor) d.mentors = [...d.mentors.filter((m) => m.userId !== r.mentor!.userId), r.mentor];
    mergeUsers(d, r.users);
  });
}

/** Studio doubt inbox and the admin doubt monitor: the doubts this person may answer, with the askers' names and plans. */
export async function loadStaffDoubts(): Promise<void> {
  const r = await api<{ doubts: AppState["doubts"]; users: PersonLite[]; subscriptions: AppState["subscriptions"] }>("GET", "/api/studio/doubts");
  overlay("doubts", (d) => {
    d.doubts = mergeById(d.doubts, r.doubts);
    d.subscriptions = mergeById(d.subscriptions, r.subscriptions.filter((x) => x.userId !== d.sessionUserId));
    mergeUsers(d, r.users);
  });
}

export interface DeskQuery { status?: string; q?: string; page?: number }
export interface DeskPage { ids: string[]; total: number; size: number; loading: boolean }
let deskQuery: DeskQuery = {};
let deskPage: DeskPage = { ids: [], total: 0, size: 30, loading: true };
const deskListeners = new Set<() => void>();
const setDesk = (p: DeskPage) => { deskPage = p; deskListeners.forEach((l) => l()); };
/** The support desk page last loaded: ticket ids in the server's order, and the total. A change refreshes it. */
export const useDeskPage = (): DeskPage => useSyncExternalStore((l) => (deskListeners.add(l), () => void deskListeners.delete(l)), () => deskPage, () => deskPage);

/** Admin support desk: one page of tickets (with internal notes) and the people on them. Without a query, the last page again. */
export async function loadSupportDesk(query?: DeskQuery): Promise<DeskPage> {
  if (query) deskQuery = query;
  setDesk({ ...deskPage, loading: true });
  const qs = new URLSearchParams(Object.entries(deskQuery).filter(([, v]) => v !== undefined && v !== "").map(([k, v]) => [k, String(v)]));
  let r: { tickets: AppState["tickets"]; users: PersonLite[]; total: number; size: number };
  try {
    r = await api("GET", `/api/admin/support?${qs}`);
  } catch (e) {
    setDesk({ ...deskPage, loading: false });
    throw e;
  }
  overlay("tickets", (d) => {
    d.tickets = mergeById(d.tickets, r.tickets);
    mergeUsers(d, r.users);
  });
  setDesk({ ids: r.tickets.map((x) => x.id), total: r.total, size: r.size, loading: false });
  return deskPage;
}

// ---- Admin back office ----

/** Admin data that is not part of the store's shape: pending name corrections and mentor booking counts. */
export interface AdminExtras {
  nameCorrections: { id: string; certificateNo: string; userId: string; learnerName: string; recipientName: string; requestedName: string }[];
  mentorBookings: Record<string, { all: number; live: number }>;
  mentorCandidates: string[];
  /** How many people hold each role. */
  roleCounts: Record<string, number>;
}
let extras: AdminExtras = { nameCorrections: [], mentorBookings: {}, mentorCandidates: [], roleCounts: {} };
const extraListeners = new Set<() => void>();
export const useAdminExtras = (): AdminExtras => useSyncExternalStore((l) => (extraListeners.add(l), () => void extraListeners.delete(l)), () => extras, () => extras);

type AdminData = Partial<Pick<AppState, "bundles" | "siteContent" | "testimonials" | "templates" | "coupons" | "rolePermissions" | "mentors">> & Partial<AdminExtras> & { settings?: Partial<AppSettings>; mentorPeople?: PersonLite[] };

/**
 * Admin: what the public catalogue leaves out (draft bundles, every testimonial, unpublished pages, templates, coupons, the full
 * settings and role table, mentor links), laid over the store, as far as this person may edit it.
 */
export async function loadAdminData(): Promise<void> {
  const r = await api<AdminData>("GET", "/api/admin/data");
  extras = { nameCorrections: r.nameCorrections ?? [], mentorBookings: r.mentorBookings ?? {}, mentorCandidates: r.mentorCandidates ?? [], roleCounts: r.roleCounts ?? {} };
  extraListeners.forEach((l) => l());
  overlay("admin", (d) => {
    if (r.bundles) d.bundles = r.bundles;
    if (r.siteContent) d.siteContent = r.siteContent;
    if (r.testimonials) d.testimonials = r.testimonials;
    if (r.templates) d.templates = r.templates;
    if (r.coupons) d.coupons = r.coupons;
    if (r.settings) d.settings = { ...d.settings, ...r.settings };
    if (r.rolePermissions) d.rolePermissions = { ...d.rolePermissions, ...r.rolePermissions };
    if (r.mentors) d.mentors = [...d.mentors.filter((m) => !r.mentors!.some((x) => x.userId === m.userId)), ...r.mentors];
    if (r.mentorPeople) mergeUsers(d, r.mentorPeople.map((u) => ({ ...u, roles: ["mentor"] })));
  });
}

/** After an admin change to public content: the catalogue again, then the admin view on top. */
export async function refreshAdmin(): Promise<void> {
  await loadPublic({ silent: true });
  await loadAdminData();
}
