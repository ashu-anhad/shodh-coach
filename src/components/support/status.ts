import type { Tone } from "~/components/ui/Card";
import type { Doubt, SupportTicket } from "~/lib/types";

export const DOUBT_STATUS: Record<Doubt["status"], { label: string; tone: Tone }> = {
  open: { label: "Open", tone: "warning" }, in_progress: { label: "In progress", tone: "accent" }, answered: { label: "Answered", tone: "accent" },
  resolved: { label: "Resolved", tone: "success" }, reopened: { label: "Reopened", tone: "warning" },
};

export const TICKET_STATUS: Record<SupportTicket["status"], { label: string; tone: Tone }> = {
  open: { label: "Open", tone: "warning" }, pending: { label: "Waiting for you", tone: "accent" }, resolved: { label: "Resolved", tone: "success" }, closed: { label: "Closed", tone: "neutral" },
};
