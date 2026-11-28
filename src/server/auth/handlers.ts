import { after } from "next/server";

import { AppError } from "~/lib/errors";
import { json, route, type Ctx } from "../api";
import { loadEnv } from "../env";
import { handlers as jobHandlers } from "../jobs/handlers";
import { runJobs } from "../jobs/runner";
import { getProviders, mockProviders } from "../providers";
import * as account from "./account";
import { schemas } from "./schemas";
import * as auth from "./service";
import { clearedCookie, cookieValue, destroySession, listSessions, resolveSessionUser, sessionCookie } from "./sessions";
import { findUserById, roleTableFor, toUserDto } from "./users";

const isSecure = () => loadEnv().NODE_ENV === "production";

function deps(ctx: Ctx<unknown>): auth.Deps {
  const env = loadEnv();
  return { db: ctx.db, providers: getProviders(ctx.db, env), appUrl: env.APP_URL, ip: (ctx.req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "unknown", userAgent: ctx.req.headers.get("user-agent") ?? undefined };
}

/** The reply to a login: the user, the CSRF token to send back on changes, and the session cookie. */
async function authed(c: Ctx<unknown>, a: auth.Authed, extra: Record<string, unknown> = {}) {
  return json({ user: a.user, csrfToken: a.session.csrfToken, rolePermissions: await roleTableFor(c.db, a.user.roles), ...extra }, 200, { "set-cookie": sessionCookie(a.session.token, a.session.expiresAt, isSecure()) });
}

const me = (ctx: Ctx<unknown>) => ctx.user!.id;

/**
 * Sends the emails a request queued, right after the reply goes out, so a verification email does not wait for the next
 * scheduled run. The scheduler is still the safety net: anything that fails here is retried there. Outside a Next.js
 * request (in tests) it simply runs at once.
 */
export async function deliverQueued(ctx: Ctx<unknown>) {
  const run = () => runJobs(ctx.db, jobHandlers, getProviders(ctx.db), 10).then(() => undefined, (e) => console.error(`[${ctx.requestId}] queued jobs failed:`, e instanceof Error ? e.message : e));
  try { after(run); } catch { await run(); }
}

export const handlers = {
  signup: route({ body: schemas.signup }, async (c) => { const r = await authed(c, await auth.signup(deps(c), c.body)); await deliverQueued(c); return r; }),
  login: route({ body: schemas.login }, async (c) => authed(c, await auth.login(deps(c), c.body))),
  logout: route({ auth: true }, async (c) => {
    const token = cookieValue(c.req);
    if (token) await destroySession(c.db, token);
    return json({ ok: true }, 200, { "set-cookie": clearedCookie(isSecure()) });
  }),
  logoutAll: route({ auth: true }, async (c) => { await account.logoutEverywhere(c.db, me(c)); return json({ ok: true }, 200, { "set-cookie": clearedCookie(isSecure()) }); }),
  verifyEmail: route({ body: schemas.token }, async (c) => ({ user: await auth.verifyEmail(deps(c), c.body.token) })),
  resendVerification: route({ body: schemas.email }, async (c) => { await auth.resendVerification(deps(c), c.body.email); await deliverQueued(c); return { ok: true }; }),
  forgotPassword: route({ body: schemas.email }, async (c) => { await auth.forgotPassword(deps(c), c.body.email); await deliverQueued(c); return { ok: true }; }),
  resetPassword: route({ body: schemas.reset }, async (c) => { await auth.resetPassword(deps(c), c.body.token, c.body.password); await deliverQueued(c); return { ok: true }; }),
  otpRequest: route({ body: schemas.otpRequest }, async (c) => { await auth.requestOtp(deps(c), c.body.mobile); return { ok: true }; }),
  otpVerify: route({ body: schemas.otpVerify }, async (c) => authed(c, await auth.verifyOtp(deps(c), c.body.mobile, c.body.code))),
  acceptPolicies: route({ auth: true, body: schemas.policies }, async (c) => ({ user: await auth.acceptPolicies(deps(c), me(c), c.body) })),

  /** Real Google sign-in starts here once credentials are configured. */
  googleStart: route({}, async (c) => {
    const url = getProviders(c.db).google.authUrl("state");
    if (!url) throw new AppError("google_not_configured", "Google sign-in is not set up yet.", 501);
    return Response.redirect(url, 302);
  }),
  /** Development only: the prototype's account chooser posts the chosen Google profile here. */
  googleDev: route({ body: schemas.googleDev }, async (c) => {
    const env = loadEnv();
    if (env.PROVIDER_MODE !== "mock" || env.NODE_ENV === "production") throw new AppError("not_found", "Not found.", 404);
    const r = await auth.loginWithGoogle(deps(c), { sub: `dev-${c.body.email}`, email: c.body.email, name: c.body.name, emailVerified: true });
    return authed(c, r, { isNew: r.isNew });
  }),

  me: route({}, async (c) => {
    const session = await resolveSessionUser(c.req, c.db);
    if (!session) return { user: null, csrfToken: null };
    const row = await findUserById(c.db, session.id);
    return { user: row ? toUserDto(row) : null, csrfToken: session.csrfToken, rolePermissions: row ? await roleTableFor(c.db, row.roles) : {} };
  }),
  onboarding: route({ auth: true, body: schemas.onboarding }, async (c) => ({ user: await account.completeOnboarding(c.db, me(c), c.body as never) })),
  profile: route({ auth: true, body: schemas.profile }, async (c) => ({ user: await account.updateProfile(c.db, me(c), c.body as never) })),
  password: route({ auth: true, body: schemas.password }, async (c) => { await auth.changePassword(deps(c), me(c), c.user!.sessionId, c.body.current, c.body.next); await deliverQueued(c); return { ok: true }; }),
  prefs: route({ auth: true, body: schemas.prefs }, async (c) => ({ user: await account.updateNotifPrefs(c.db, me(c), c.body) })),
  exportData: route({ auth: true }, async (c) => account.exportData(c.db, me(c))),
  requestDeletion: route({ auth: true }, async (c) => ({ user: await account.requestDeletion(c.db, me(c), new Date()) })),
  cancelDeletion: route({ auth: true }, async (c) => ({ user: await account.cancelDeletion(c.db, me(c)) })),
  sessions: route({ auth: true }, async (c) => ({ sessions: (await listSessions(c.db, me(c))).map((s) => ({ ...s, current: s.id === c.user!.sessionId, id: s.id.slice(0, 12) })) })),

  /** Development only: what the mock email and SMS providers "sent". */
  devOutbox: route({}, async () => {
    const env = loadEnv();
    if (env.PROVIDER_MODE !== "mock" || env.NODE_ENV === "production") throw new AppError("not_found", "Not found.", 404);
    const m = mockProviders();
    return { emails: m.email.sent, sms: m.messages.sent };
  }),
};
