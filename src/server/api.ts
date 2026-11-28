import { randomUUID, timingSafeEqual } from "node:crypto";

import { type ZodType } from "zod";

import { AppError } from "~/lib/errors";
import { resolveSessionUser } from "./auth/sessions";
import { getDb, type Db } from "./db/client";
import { errorFields, log } from "./log";

export interface SessionUser {
  id: string;
  roles: string[];
  permissions: Set<string>;
  sessionId?: string;
  csrfToken?: string;
}

export interface Ctx<B> {
  req: Request;
  db: Db;
  body: B;
  user: SessionUser | null;
  params: Record<string, string>;
  requestId: string;
}

export interface RouteOptions<B> {
  /** Parse and check the JSON body with this schema. */
  body?: ZodType<B>;
  /** Needs a logged-in user. */
  auth?: boolean;
  /** Works for visitors too, and knows the user when someone is logged in (a guest can register for a free session). */
  optionalAuth?: boolean;
  /** Needs a logged-in user holding at least one of these permissions. */
  permission?: string[];
  /** Replaced in tests and, from phase B1, by the real session lookup. */
  resolveUser?: (req: Request, db: Db) => Promise<SessionUser | null>;
  getDb?: () => Db;
}

const MAX_BODY_BYTES = 1_000_000;
/** Requests slower than this are logged, to watch the 500 ms p95 target (NFR-02) in production logs. */
const SLOW_MS = 1_000;

export const json = (data: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(data === undefined ? null : JSON.stringify(data), { status: data === undefined ? 204 : status, headers: { "content-type": "application/json", "cache-control": "no-store", ...headers } });

/**
 * One wrapper for every API route: request id, JSON body checked with zod, login and permission checks, and errors turned
 * into `{ code, message }` with the right status. Unexpected errors are logged with the request id and never leak details.
 */
export function route<B = undefined>(opts: RouteOptions<B>, handler: (ctx: Ctx<B>) => Promise<unknown>) {
  return async (req: Request, routeCtx?: { params?: Promise<Record<string, string>> | Record<string, string> }): Promise<Response> => {
    const requestId = req.headers.get("x-request-id") ?? randomUUID();
    const headers = { "x-request-id": requestId };
    const started = Date.now();
    const where = () => ({ requestId, method: req.method, path: safePath(req.url), ms: Date.now() - started });
    try {
      const db = (opts.getDb ?? getDb)();
      checkOrigin(req);
      // Who is asking is settled before the body is read, so a refused caller learns nothing about the expected input.
      const user = opts.auth || opts.permission || opts.optionalAuth ? await (opts.resolveUser ?? resolveSessionUser)(req, db) : null;
      if ((opts.auth || opts.permission) && !user) throw new AppError("unauthenticated", "Log in to continue.", 401);
      if (user?.csrfToken !== undefined && !SAFE.has(req.method) && !safeEqualStr(req.headers.get("x-csrf-token") ?? "", user.csrfToken)) throw new AppError("csrf_invalid", "Your session check failed. Reload the page and try again.", 403);
      if (opts.permission && user && !opts.permission.some((p) => user.permissions.has(p))) throw new AppError("forbidden", "You don't have permission to do this.", 403);
      let body = undefined as B;
      if (opts.body) {
        if (!(req.headers.get("content-type") ?? "").includes("application/json")) throw new AppError("unsupported_media_type", "Send the request as JSON.", 415);
        const text = await req.text();
        if (text.length > MAX_BODY_BYTES) throw new AppError("too_large", "The request is too large.", 413);
        let raw: unknown;
        try { raw = JSON.parse(text); } catch { throw new AppError("invalid_json", "The request is not valid JSON.", 400); }
        const parsed = opts.body.safeParse(raw);
        if (!parsed.success) throw new AppError("invalid_input", parsed.error.issues[0]?.message ?? "Check the details and try again.", 422);
        body = parsed.data;
      }
      const params = routeCtx?.params ? await routeCtx.params : {};
      const result = await handler({ req, db, body, user, params, requestId });
      const res = result instanceof Response ? result : json(result, 200, headers);
      if (Date.now() - started > SLOW_MS) log("warn", "slow_request", { ...where(), status: res.status });
      return res;
    } catch (e) {
      if (e instanceof AppError) {
        if (e.status >= 500) log("warn", "service_unavailable", { ...where(), status: e.status, code: e.code });
        return json({ code: e.code, message: e.message }, e.status, headers);
      }
      log("error", "unexpected_error", { ...where(), status: 500, ...errorFields(e) });
      return json({ code: "internal", message: "Something went wrong. Please try again." }, 500, headers);
    }
  };
}

/** The path without the query string, which can carry tokens. */
function safePath(url: string) {
  try { return new URL(url).pathname; } catch { return ""; }
}

const SAFE = new Set(["GET", "HEAD", "OPTIONS"]);
const safeEqualStr = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

/** A browser sends Origin on form and fetch POSTs. If it names another site, refuse: this stops cross-site request forgery. */
function checkOrigin(req: Request) {
  if (SAFE.has(req.method)) return;
  const origin = req.headers.get("origin");
  if (!origin) return; // not a browser request (a webhook or a script); those authenticate in other ways
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? new URL(req.url).host;
  let originHost = "";
  try { originHost = new URL(origin).host; } catch { /* falls through to refusal */ }
  if (originHost !== host) throw new AppError("bad_origin", "This request came from another site.", 403);
}
