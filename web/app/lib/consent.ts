import { useSyncExternalStore } from "react";

// Cookie consent choice (FR-WEB-13, LEG-07). Module 04 adds "Manage" and loads GA4 only after "accepted".
export type CookieConsent = "accepted" | "rejected";
export const CONSENT_KEY = "oa_cookie_consent";

const listeners = new Set<() => void>();

export function readConsent(): CookieConsent | null {
  try {
    const value = window.localStorage.getItem(CONSENT_KEY);
    return value === "accepted" || value === "rejected" ? value : null;
  } catch {
    return null;
  }
}

export function setConsent(value: CookieConsent) {
  try {
    window.localStorage.setItem(CONSENT_KEY, value);
  } catch {
    // Storage blocked: the banner shows again next visit.
  }
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** `undefined` during pre-render and hydration, so the banner never flashes into static HTML. */
export function useCookieConsent(): CookieConsent | null | undefined {
  return useSyncExternalStore(subscribe, readConsent, () => undefined);
}
