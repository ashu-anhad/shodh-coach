import { useSyncExternalStore } from "react";

import { AppError } from "~/lib/errors";
import { mutate } from "~/lib/store";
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

/** Puts the logged-in user (or nobody) into the store the pages read from. */
export function adoptUser(user: User | null) {
  mutate((d) => {
    if (user) {
      d.users = [user, ...d.users.filter((u) => u.id !== user.id && u.email !== user.email)];
      d.sessionUserId = user.id;
    } else d.sessionUserId = null;
  });
}

export async function loadSession(): Promise<User | null> {
  try {
    const r = await api<{ user: User | null; csrfToken: string | null }>("GET", "/api/me");
    setCsrf(r.csrfToken);
    adoptUser(r.user);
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
  return r.user;
}
