// Rules for live sessions, mentoring, doubts and tickets that the browser and the server share, so they cannot drift.
import type { Mentor, MentoringBooking, SupportTicket, TicketCategory } from "./types";

/** Out-of-scope (general) questions per calendar month by plan (FR-SUP-08). Questions inside a course you own are unlimited. */
export const DOUBT_QUOTA = { none: 3, basic: 5, pro: 15, premium: 50 } as const;
/** Answer targets in hours by plan (FR-SUP-04). */
export const DOUBT_SLA_HOURS = { none: 48, basic: 48, pro: 24, premium: 24 } as const;
export type PlanTier = keyof typeof DOUBT_QUOTA;
export const tierOf = (planCode: string | undefined): PlanTier => (planCode && planCode in DOUBT_QUOTA ? (planCode as PlanTier) : "none");

/** The calendar month in IST ("2026-11"), which is how quotas and included sessions are counted. */
export const istMonth = (iso: string | Date) => new Date(new Date(iso).getTime() + 5.5 * 3600e3).toISOString().slice(0, 7);

/** When a doubt should be answered by: its own deadline, or (older data) the plan's target from when it was asked. */
export const doubtDueAt = (d: { createdAt: string; dueAt?: string }, tier: PlanTier) => new Date(d.dueAt ?? new Date(new Date(d.createdAt).getTime() + DOUBT_SLA_HOURS[tier] * 3600e3).toISOString());

// ---- Attachments ----

export interface UploadedFile {
  name: string;
  size: number;
  /** The picked file, sent to the server in API mode. The demo keeps only the name and size. */
  file?: File;
}
export const ATTACHMENT_TYPES = /\.(png|jpe?g|gif|pdf|docx?|xlsx?|csv|sav|spv|txt)$/i;
export const MAX_ATTACHMENTS = 3;
/** All files of one question or booking together: the launch limit on this hosting (decision D3). */
export const MAX_FILE_MB = 4;

export function checkFiles(files: Pick<UploadedFile, "name" | "size">[]): string | null {
  if (files.length > MAX_ATTACHMENTS) return `Attach at most ${MAX_ATTACHMENTS} files.`;
  for (const f of files) if (!ATTACHMENT_TYPES.test(f.name)) return `“${f.name}” is not allowed. Use an image, PDF, Word, Excel, CSV or SPSS file.`;
  if (files.reduce((s, f) => s + f.size, 0) > MAX_FILE_MB * 1024 * 1024) return `The files together are larger than ${MAX_FILE_MB} MB.`;
  return null;
}

// ---- Tickets ----

export const TICKET_PRIORITY: Record<TicketCategory, SupportTicket["priority"]> = { payment: "high", access: "high", technical: "normal", account: "normal", other: "low" };
export const TICKET_CATEGORY: Record<TicketCategory, string> = { payment: "Payment or refund", access: "Course access", technical: "Technical problem", account: "Account", other: "Something else" };
export const ticketNo = (n: number) => `TK-${String(n).padStart(4, "0")}`;

// ---- Mentoring ----

export const CANCEL_FREE_HOURS = 24;
export const MAX_RESCHEDULES = 2;
export const MONTHLY_CREDITS: Record<string, number> = { premium: 1 };
export const BOOKING_DAYS_AHEAD = 14;
/** An unpaid booking holds its slot for 30 minutes. */
export const HOLD_MINUTES = 30;

export const holdsSlot = (b: Pick<MentoringBooking, "status" | "createdAt">, now = Date.now()) =>
  b.status === "booked" || (b.status === "pending_payment" && now - new Date(b.createdAt).getTime() < HOLD_MINUTES * 60e3);

export function priceFor(mentor: Pick<Mentor, "price30Paise" | "price60Paise">, durationMin: 30 | 60, discountPct: number): number {
  const base = durationMin === 30 ? mentor.price30Paise : mentor.price60Paise;
  return Math.round((base * (100 - discountPct)) / 100);
}

// ---- Live sessions ----

/** The join link shows from 15 minutes before the start (FR-LIVE-08). */
export const JOIN_WINDOW_MIN = 15;
/** A YouTube Live stream opens on the session page this many minutes before the start (browser and server). */
export const STREAM_WINDOW_MIN = 30;

/** Meeting links are pasted by hosts and mentors (decision D6); only https links are accepted. */
export function checkMeetingUrl(url: string): string | null {
  if (!url.trim()) return null;
  try {
    const u = new URL(url.trim());
    return u.protocol === "https:" ? null : "Use an https meeting link.";
  } catch {
    return "Enter the full meeting link, starting with https://.";
  }
}
