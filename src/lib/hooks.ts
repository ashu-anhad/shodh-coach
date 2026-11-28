"use client";

import { useEffect, useMemo, useSyncExternalStore } from "react";

import { loadPublic, loadSession, useSessionChecked } from "~/lib/api/client";
import { API_MODE } from "~/lib/api/mode";
import { hydrate, hydration, store } from "./store";
import type { AppState, Role, User } from "./types";

/**
 * Read from the store. The selector must return something that already exists in the state
 * (`s.courses`, `s.users`, ...), never a new array or object, or React will loop.
 * Derive filtered or sorted lists with `useMemo` around the result.
 */
export function useAppState<T>(select: (s: AppState) => T): T {
  return useSyncExternalStore(
    store.subscribe,
    () => select(store.getState()),
    () => select(store.getServerState()),
  );
}

/** False during server rendering and the first client render; true once saved data is loaded. */
export function useHydrated(): boolean {
  return useSyncExternalStore(hydration.subscribe, hydration.getSnapshot, hydration.getServerSnapshot);
}

/** Mount once near the root: loads saved demo data after the first render. */
export function useStoreHydration() {
  useEffect(() => {
    hydrate();
    if (API_MODE) void Promise.all([loadSession(), loadPublic()]);
  }, []);
}

export function useCurrentUser(): { user: User | null; ready: boolean } {
  const users = useAppState((s) => s.users);
  const id = useAppState((s) => s.sessionUserId);
  const hydrated = useHydrated();
  const checked = useSessionChecked();
  const ready = hydrated && (!API_MODE || checked);
  const user = useMemo(() => users.find((u) => u.id === id) ?? null, [users, id]);
  return { user, ready };
}

export function hasRole(user: User | null | undefined, ...roles: Role[]): boolean {
  return !!user && user.roles.some((r) => roles.includes(r));
}
