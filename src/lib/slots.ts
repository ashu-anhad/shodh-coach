import type { Mentor } from "./types";

// Mentor availability is set as weekly hours in IST. Slots are generated in UTC and shown in the learner's zone.
const IST_OFFSET = "+05:30";

export interface Slot {
  start: string; // ISO UTC
  end: string;
  durationMin: number;
}

function istDate(year: number, month: number, day: number, time: string): Date {
  const pad = (n: number) => String(n).padStart(2, "0");
  return new Date(`${year}-${pad(month)}-${pad(day)}T${time}:00${IST_OFFSET}`);
}

/**
 * Open slots for a mentor over the next `days` days, on a 30-minute grid. Respects minimum notice,
 * the buffer around existing bookings and the daily maximum. `taken` lists already booked starts (ISO).
 */
export function availableSlots(
  mentor: Pick<Mentor, "weekly" | "bufferMin" | "maxPerDay">,
  from: Date,
  days: number,
  durationMin: 30 | 60,
  taken: { start: string; durationMin: number }[] = [],
  minNoticeHours = 12,
): Slot[] {
  const earliest = from.getTime() + minNoticeHours * 3600e3;
  const stepMs = 30 * 60e3;
  const slots: Slot[] = [];
  const dayMs = 86400e3;
  // Walk IST calendar days: shift "now" into IST before reading its date.
  const istNow = new Date(from.getTime() + 5.5 * 3600e3);

  for (let d = 0; d < days; d++) {
    const day = new Date(istNow.getTime() + d * dayMs);
    const y = day.getUTCFullYear();
    const m = day.getUTCMonth() + 1;
    const dd = day.getUTCDate();
    const weekday = day.getUTCDay();
    const perDay: Slot[] = [];
    for (const rule of mentor.weekly.filter((w) => w.weekday === weekday)) {
      const windowStart = istDate(y, m, dd, rule.start).getTime();
      const windowEnd = istDate(y, m, dd, rule.end).getTime();
      for (let t = windowStart; t + durationMin * 60e3 <= windowEnd; t += stepMs) {
        if (t < earliest) continue;
        const end = t + durationMin * 60e3;
        const clash = taken.some((b) => {
          const bs = new Date(b.start).getTime();
          const be = bs + b.durationMin * 60e3;
          return t < be + mentor.bufferMin * 60e3 && end + mentor.bufferMin * 60e3 > bs;
        });
        if (!clash) perDay.push({ start: new Date(t).toISOString(), end: new Date(end).toISOString(), durationMin });
      }
    }
    const bookedToday = taken.filter((b) => {
      const bs = new Date(b.start).getTime() + 5.5 * 3600e3;
      return new Date(bs).getUTCDate() === dd && new Date(bs).getUTCMonth() + 1 === m;
    }).length;
    slots.push(...perDay.slice(0, Math.max(0, mentor.maxPerDay - bookedToday) * 3)); // up to 3 start options per allowed session
  }
  return slots;
}

export function groupByLocalDay(slots: Slot[], timeZone: string): { day: string; slots: Slot[] }[] {
  const fmt = new Intl.DateTimeFormat("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone });
  const groups = new Map<string, Slot[]>();
  for (const s of slots) {
    const key = fmt.format(new Date(s.start));
    groups.set(key, [...(groups.get(key) ?? []), s]);
  }
  return [...groups.entries()].map(([day, list]) => ({ day, slots: list }));
}

export const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
