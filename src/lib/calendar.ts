import type { LiveSession } from "./types";

const stamp = (iso: string) => iso.replace(/[-:]/g, "").replace(/\.\d{3}/, "");
const endOf = (s: LiveSession) => new Date(new Date(s.startsAt).getTime() + s.durationMin * 60e3).toISOString();

/** Calendar file for "Add to calendar" (FR-LIVE-07). The join link is not included. */
export function buildIcs(session: LiveSession, pageUrl: string): string {
  return [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//One Academy//Live sessions//EN", "BEGIN:VEVENT",
    `UID:${session.id}@oneacademy.in`, `DTSTAMP:${stamp(new Date().toISOString())}`,
    `DTSTART:${stamp(session.startsAt)}`, `DTEND:${stamp(endOf(session))}`,
    `SUMMARY:${session.title}`, `DESCRIPTION:Details and join link: ${pageUrl}`, `URL:${pageUrl}`,
    "END:VEVENT", "END:VCALENDAR",
  ].join("\r\n");
}

export function googleCalendarUrl(session: LiveSession, pageUrl: string): string {
  const params = new URLSearchParams({
    action: "TEMPLATE", text: session.title, dates: `${stamp(session.startsAt)}/${stamp(endOf(session))}`,
    details: `Details and join link: ${pageUrl}`,
  });
  return `https://calendar.google.com/calendar/render?${params}`;
}

export function downloadText(filename: string, text: string, mime = "text/plain") {
  const url = URL.createObjectURL(new Blob([text], { type: mime }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
