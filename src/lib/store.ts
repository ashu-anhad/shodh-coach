/*
 * The prototype's whole "database": one object holding every collection, kept in memory, saved to
 * localStorage and shared across tabs. Components read it through hooks (hooks.ts) and change it only
 * through services (services/*), which stand in for the future API.
 */
import { createEmptyState, createSeedState, SEED_VERSION } from "~/data/seed";
import { API_MODE } from "./api/mode";
import type { AppState } from "./types";

export const STORAGE_KEY = "shodhcoach.demo";

// Same object on the server and on the client's first render, so hydration always matches.
const seedSnapshot: AppState = API_MODE ? createEmptyState() : createSeedState();
let state: AppState = seedSnapshot;
let hydrated = false;
let persistTimer: ReturnType<typeof setTimeout> | undefined;

const listeners = new Set<() => void>();
const hydratedListeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

function persistNow() {
  if (API_MODE) return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Storage full or blocked: the prototype keeps working for this tab.
  }
}

function persistSoon() {
  if (typeof window === "undefined" || API_MODE) return;
  clearTimeout(persistTimer);
  persistTimer = setTimeout(persistNow, 250);
}

function load(raw: string | null): AppState | null {
  if (!raw) return null;
  try {
    const saved = JSON.parse(raw) as AppState;
    if (saved.seedVersion !== SEED_VERSION) return null; // seed changed: start fresh
    return { ...createSeedState(), ...saved }; // collections added since are filled from the seed
  } catch {
    return null;
  }
}

export const store = {
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  getState: () => state,
  getServerState: () => seedSnapshot,
};

export const hydration = {
  subscribe(listener: () => void) {
    hydratedListeners.add(listener);
    return () => {
      hydratedListeners.delete(listener);
    };
  },
  getSnapshot: () => hydrated,
  getServerSnapshot: () => false,
};

/** Load saved data once, after the first client render. Also follows changes made in other tabs. */
export function hydrate() {
  if (hydrated || typeof window === "undefined") return;
  // In API mode the server is the source of truth, so nothing is read from or written to the browser.
  const saved = API_MODE ? null : load(window.localStorage.getItem(STORAGE_KEY));
  if (saved) state = saved;
  hydrated = true;
  hydratedListeners.forEach((l) => l());
  emit();
  window.addEventListener("storage", (event) => {
    if (event.key !== STORAGE_KEY) return;
    const next = load(event.newValue);
    if (next) {
      state = next;
      emit();
    }
  });
}

/** Change the data. The callback edits a copy, so every change produces a new state object. */
export function mutate(change: (draft: AppState) => void) {
  const next = structuredClone(state);
  change(next);
  state = next;
  emit();
  persistSoon();
}

export function resetDemo() {
  state = createSeedState();
  emit();
  persistNow();
}
