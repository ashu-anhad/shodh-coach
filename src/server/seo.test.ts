import { describe, expect, it } from "vitest";

import { createSeedState } from "~/data/seed";
import robots from "~/app/robots";
import sitemap from "~/app/sitemap";
import { bundleJsonLd, courseJsonLd, courseMetadata, jsonLd, sessionJsonLd } from "./seo";

const state = createSeedState();

describe("structured data and metadata", () => {
  it("describes a course with its price in rupees and a rating only when there are ratings", () => {
    const c = state.courses.find((x) => x.id === "c05")!;
    const ld = courseJsonLd(c, "https://x.test/courses/c5");
    expect(ld).toMatchObject({ "@type": "Course", name: c.title, offers: { priceCurrency: "INR", price: (c.pricePaise / 100).toFixed(2) } });
    expect(ld).toHaveProperty("aggregateRating");
    expect(courseJsonLd({ ...c, ratingCount: 0 }, "u")).not.toHaveProperty("aggregateRating");
  });
  it("builds a title, a description of sensible length and a canonical link", () => {
    const c = state.courses[3];
    const m = courseMetadata({ ...c, seoTitle: "Custom title", seoDescription: undefined, description: "d".repeat(400) }, "https://x.test/courses/c");
    expect(m.title).toBe("Custom title");
    expect((m.description ?? "").length).toBeLessThanOrEqual(158);
    expect(m.alternates?.canonical).toBe("https://x.test/courses/c");
  });
  it("describes a live session as an online event and a bundle as a product", () => {
    const s = state.sessions[0];
    expect(sessionJsonLd(s, "u")).toMatchObject({ "@type": "Event", eventAttendanceMode: "https://schema.org/OnlineEventAttendanceMode" });
    expect(sessionJsonLd({ ...s, status: "cancelled" }, "u").eventStatus).toBe("https://schema.org/EventCancelled");
    expect(bundleJsonLd(state.bundles[0], "u")["@type"]).toBe("Product");
  });
  it("cannot be used to break out of the script tag", () => {
    const out = jsonLd({ name: "</script><script>alert(1)</script>" });
    expect(out).not.toContain("</script>");
    expect(JSON.parse(out).name).toBe("</script><script>alert(1)</script>");
  });
});

describe("sitemap and robots", () => {
  it("lists public pages and published courses, never drafts or private areas", async () => {
    const urls = (await sitemap()).map((e) => e.url);
    expect(urls.some((u) => u.endsWith("/courses"))).toBe(true);
    expect(urls.filter((u) => u.includes("/courses/")).length).toBe(state.courses.filter((c) => c.status === "published").length);
    expect(urls.some((u) => u.includes("psychology-draft") || u.includes("/admin") || u.includes("/studio") || u.includes("/dashboard"))).toBe(false);
    expect(urls.some((u) => u.includes("/legal/privacy"))).toBe(true);
  });
  it("blocks private areas and points to the sitemap", () => {
    const r = robots();
    const rule = Array.isArray(r.rules) ? r.rules[0] : r.rules;
    expect(rule.allow).toBe("/");
    expect(rule.disallow).toEqual(expect.arrayContaining(["/api/", "/admin", "/studio", "/dashboard"]));
    expect(r.sitemap).toMatch(/\/sitemap\.xml$/);
  });
});
