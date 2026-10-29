import createClient, { type Middleware } from "openapi-fetch";

import type { paths } from "./schema";

export const CSRF_COOKIE = "oa_csrf";
export const CSRF_HEADER = "X-CSRF-Token";
const UNSAFE_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export function readCookie(name: string, cookieString: string = document.cookie): string | null {
  for (const part of cookieString.split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) return decodeURIComponent(rest.join("="));
  }
  return null;
}

/** Double-submit CSRF: copy the `oa_csrf` cookie into `X-CSRF-Token` on unsafe methods. */
export const csrfMiddleware: Middleware = {
  onRequest({ request }) {
    if (!UNSAFE_METHODS.has(request.method.toUpperCase())) return undefined;
    const token = typeof document === "undefined" ? null : readCookie(CSRF_COOKIE);
    if (token) request.headers.set(CSRF_HEADER, token);
    return request;
  },
};

/** The only way the web app calls the API. Paths include the `/api` prefix. */
// Absolute origin so Request() also works outside the browser (tests, pre-render).
const baseUrl = typeof window === "undefined" ? "" : window.location.origin;

export const api = createClient<paths>({ baseUrl, credentials: "include" });
api.use(csrfMiddleware);
