import { describe, expect, it } from "vitest";

import { createSeedState } from "~/data/seed";
import { gstReport, learnersReport, REPORTS, salesReport, supportReport } from "./reports";

const s = createSeedState();
const all = { from: "2026-01-01", to: "2026-12-31" };

describe("reports", () => {
  it("adds up sales for a date range", () => {
    const r = salesReport(s, all);
    expect(r.rows.length).toBe(3);
    expect(r.summary.find((x) => x.label === "Gross sales (₹)")?.value).toBe((249800 + 161910 + 349900) / 100);
    expect(salesReport(s, { from: "2026-11-01", to: "2026-11-30" }).rows.length).toBe(1); // only Priya's November order
    expect(salesReport(s, { from: "2025-01-01", to: "2025-12-31" }).rows.length).toBe(0);
  });
  it("splits GST by supply state and its parts add back to the total", () => {
    const r = gstReport(s, all);
    expect(r.rows.length).toBe(3);
    for (const row of r.rows) expect(Math.abs((row[5] as number) + (row[6] as number) + (row[7] as number) + (row[8] as number) - (row[9] as number))).toBeLessThan(0.02);
    const rajesh = r.rows.find((x) => String(x[2]).includes("Rajesh"))!; // Delhi buyer: IGST only
    expect(rajesh[8]).toBeGreaterThan(0);
    expect(rajesh[6]).toBe(0);
  });
  it("reports learners, support and every other report without errors", () => {
    expect(learnersReport(s, all).rows.length).toBeGreaterThan(20);
    expect(supportReport(s, all).summary[0].value).toBe(1);
    for (const f of Object.values(REPORTS)) {
      const r = f(s, all);
      expect(r.rows.every((x) => x.length === r.columns.length)).toBe(true);
    }
  });
});
