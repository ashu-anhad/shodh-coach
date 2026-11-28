import { describe, expect, it } from "vitest";

import { checkFiles, checkMeetingUrl, doubtDueAt, holdsSlot, istMonth, MAX_FILE_MB, priceFor, ticketNo, tierOf } from "./support";

describe("shared support rules", () => {
  it("checks attachment count, type and total size", () => {
    expect(checkFiles([{ name: "a.pdf", size: 100 }])).toBeNull();
    expect(checkFiles([1, 2, 3, 4].map((i) => ({ name: `${i}.png`, size: 1 })))).toMatch(/at most 3/);
    expect(checkFiles([{ name: "run.exe", size: 1 }])).toMatch(/not allowed/);
    const half = (MAX_FILE_MB * 1024 * 1024) / 2;
    expect(checkFiles([{ name: "a.csv", size: half }, { name: "b.csv", size: half }])).toBeNull();
    expect(checkFiles([{ name: "a.csv", size: half }, { name: "b.csv", size: half + 1 }])).toMatch(/together/);
  });

  it("accepts only https meeting links, or none", () => {
    expect(checkMeetingUrl("")).toBeNull();
    expect(checkMeetingUrl("https://meet.google.com/abc-defg-hij")).toBeNull();
    expect(checkMeetingUrl("http://zoom.us/j/1")).toMatch(/https/);
    expect(checkMeetingUrl("javascript:alert(1)")).toMatch(/https/);
    expect(checkMeetingUrl("zoom meeting")).toMatch(/full meeting link/);
  });

  it("works out deadlines, months, tiers, holds, prices and ticket numbers", () => {
    expect(doubtDueAt({ createdAt: "2026-11-28T10:00:00.000Z" }, "pro").toISOString()).toBe("2026-11-29T10:00:00.000Z");
    expect(doubtDueAt({ createdAt: "2026-11-28T10:00:00.000Z", dueAt: "2026-12-01T00:00:00.000Z" }, "pro").toISOString()).toBe("2026-12-01T00:00:00.000Z");
    expect(istMonth("2026-11-30T18:30:00.000Z")).toBe("2026-12");
    expect(tierOf("premium")).toBe("premium");
    expect(tierOf("enterprise")).toBe("none");
    const now = Date.parse("2026-11-28T10:00:00.000Z");
    expect(holdsSlot({ status: "pending_payment", createdAt: "2026-11-28T09:45:00.000Z" }, now)).toBe(true);
    expect(holdsSlot({ status: "pending_payment", createdAt: "2026-11-28T09:15:00.000Z" }, now)).toBe(false);
    expect(priceFor({ price30Paise: 99900, price60Paise: 179900 }, 60, 20)).toBe(143920);
    expect(ticketNo(12)).toBe("TK-0012");
  });
});
