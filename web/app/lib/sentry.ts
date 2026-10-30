import * as Sentry from "@sentry/react";

let started = false;

/** Start Sentry in the browser when `VITE_SENTRY_DSN` is set. */
export function initSentry() {
  const dsn = import.meta.env.VITE_SENTRY_DSN as string | undefined;
  if (started || !dsn || typeof window === "undefined") return;
  Sentry.init({
    dsn,
    environment: (import.meta.env.VITE_ENV as string | undefined) ?? import.meta.env.MODE,
    sendDefaultPii: false,
  });
  started = true;
}

export function reportError(error: unknown) {
  if (started) Sentry.captureException(error);
  else if (import.meta.env.DEV) console.error(error);
}
