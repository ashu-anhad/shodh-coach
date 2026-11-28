import { describe, expect, it } from "vitest";

import { availableSlots } from "./slots";

// Tuesdays 18:00-21:00 IST (12:30-15:30 UTC).
const mentor = { weekly: [{ weekday: 2, start: "18:00", end: "21:00" }], bufferMin: 15, maxPerDay: 4 };
// Monday 30 Nov 2026, 10:00 UTC: the next Tuesday is 1 Dec.
const NOW = new Date("2026-11-30T10:00:00.000Z");

describe("availableSlots", () => {
  it("generates 30-minute-grid starts inside the weekly window, in UTC", () => {
    const slots = availableSlots(mentor, NOW, 3, 60);
    expect(slots[0].start).toBe("2026-12-01T12:30:00.000Z"); // 18:00 IST
    expect(slots.every((s) => new Date(s.end).getTime() - new Date(s.start).getTime() === 3600e3)).toBe(true);
    expect(slots.at(-1)!.end <= "2026-12-01T15:30:00.000Z").toBe(true); // never past 21:00 IST
  });
  it("respects the minimum notice", () => {
    const soon = new Date("2026-12-01T10:00:00.000Z"); // 2.5 h before the window opens
    expect(availableSlots(mentor, soon, 1, 30).length).toBe(0);
  });
  it("keeps a buffer around existing bookings", () => {
    const taken = [{ start: "2026-12-01T13:00:00.000Z", durationMin: 60 }];
    const starts = availableSlots(mentor, NOW, 3, 30, taken).map((s) => s.start);
    expect(starts).not.toContain("2026-12-01T13:00:00.000Z");
    expect(starts).not.toContain("2026-12-01T14:00:00.000Z"); // inside the 15-minute buffer after a 60-minute booking
    expect(starts).not.toContain("2026-12-01T12:30:00.000Z"); // ends at 13:00, inside the buffer before the booking
    expect(starts[0]).toBe("2026-12-01T14:30:00.000Z");
  });
  it("returns nothing on days without availability", () => {
    expect(availableSlots(mentor, new Date("2026-12-02T00:00:00.000Z"), 1, 30)).toHaveLength(0);
  });
});
