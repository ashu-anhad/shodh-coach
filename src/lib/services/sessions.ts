import { mutate, store } from "../store";
import type { AppState, LiveSession, SessionRegistration, User } from "../types";
import { AppError, delay, nowIso, uid } from "./base";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export type Eligibility =
  | { ok: true }
  | { ok: false; reason: "login" | "course" | "paid" | "ended" | "cancelled"; courseId?: string };

/** Who may register (BRD FR-LIVE-04): everyone, logged-in users, course/bundle learners, or paid tickets. */
export function eligibility(state: AppState, session: LiveSession, user: User | null): Eligibility {
  if (session.status === "ended") return { ok: false, reason: "ended" };
  if (session.status === "cancelled") return { ok: false, reason: "cancelled" };
  if (session.access === "public") return { ok: true };
  if (!user) return { ok: false, reason: "login" };
  if (session.access === "registered") return { ok: true };
  if (session.access === "course") {
    const enrolled = state.enrolments.some((e) => e.userId === user.id && e.courseId === session.courseId && e.status === "active");
    return enrolled ? { ok: true } : { ok: false, reason: "course", courseId: session.courseId };
  }
  // Paid tickets: the ticket order (round 4) creates the registration.
  const bought = state.registrations.some((r) => r.sessionId === session.id && r.userId === user.id && r.status !== "cancelled");
  return bought ? { ok: true } : { ok: false, reason: "paid" };
}

export const myRegistration = (state: AppState, sessionId: string, user: User | null) =>
  user ? state.registrations.find((r) => r.sessionId === sessionId && r.userId === user.id && r.status !== "cancelled") : undefined;

export async function registerForSession(input: { sessionId: string; user: User | null; name?: string; email?: string }): Promise<SessionRegistration> {
  await delay();
  const state = store.getState();
  const session = state.sessions.find((s) => s.id === input.sessionId);
  if (!session) throw new AppError("not_found", "Session not found.", 404);
  const name = input.user?.fullName ?? input.name?.trim() ?? "";
  const email = (input.user?.email ?? input.email ?? "").trim().toLowerCase();
  if (!name) throw new AppError("name_required", "Enter your name.", 422);
  if (!EMAIL.test(email)) throw new AppError("invalid_email", "Enter a valid email address.", 422);
  const check = eligibility(state, session, input.user);
  if (!check.ok && !(check.reason === "paid")) throw new AppError("not_eligible", "You can't register for this session.", 403);
  if (state.registrations.some((r) => r.sessionId === session.id && r.email === email && r.status !== "cancelled")) {
    throw new AppError("already_registered", "You are already registered for this session.", 409);
  }
  const full = !!session.capacity && session.registered >= session.capacity;
  const registration: SessionRegistration = {
    id: uid("rg"), sessionId: session.id, userId: input.user?.id, name, email, status: full ? "waitlist" : "registered", createdAt: nowIso(),
  };
  mutate((d) => {
    d.registrations.push(registration);
    const s = d.sessions.find((x) => x.id === session.id);
    if (s && !full) s.registered += 1;
    if (!input.user) d.leads.unshift({ id: uid("l"), type: "webinar", name, email, createdAt: nowIso() });
    d.mailbox.unshift({
      id: uid("m"), to: email, createdAt: nowIso(),
      subject: full ? `You're on the waitlist: ${session.title}` : `You're registered: ${session.title}`,
      body: full ? "The session is full. We'll email you if a seat opens up." : "You'll get reminders 24 hours and 1 hour before. The join link appears on the session page 15 minutes before the start.",
      link: `/live/${session.slug}`,
    });
  });
  return registration;
}

/** Cancel a registration; the oldest waitlisted person is promoted into the freed seat (FR-LIVE-05). */
export async function cancelRegistration(registrationId: string): Promise<void> {
  await delay();
  mutate((d) => {
    const reg = d.registrations.find((r) => r.id === registrationId);
    if (!reg || reg.status === "cancelled") return;
    const wasSeated = reg.status === "registered";
    reg.status = "cancelled";
    const session = d.sessions.find((s) => s.id === reg.sessionId);
    if (!session || !wasSeated) return;
    const next = d.registrations.filter((r) => r.sessionId === session.id && r.status === "waitlist").sort((a, b) => a.createdAt.localeCompare(b.createdAt))[0];
    if (next) {
      next.status = "registered";
      d.mailbox.unshift({ id: uid("m"), to: next.email, createdAt: nowIso(), subject: `A seat opened up: ${session.title}`, body: "You've been moved off the waitlist and are now registered.", link: `/live/${session.slug}` });
    } else session.registered = Math.max(0, session.registered - 1);
  });
}
