import { describe, expect, it } from "vitest";

import { createSeedState } from "~/data/seed";
import { distance, scoreItem, searchAll } from "./search";

const state = createSeedState();

describe("distance", () => {
  it("counts single-character typos", () => {
    expect(distance("litrature", "literature", 2)).toBe(1);
    expect(distance("spss", "spss", 2)).toBe(0);
    expect(distance("abc", "wxyz", 2)).toBeGreaterThan(2);
  });
});

describe("scoreItem", () => {
  it("needs every query word to match", () => {
    expect(scoreItem("spss regression", [{ text: "SPSS for researchers", weight: 1 }])).toBe(0);
    expect(scoreItem("spss researchers", [{ text: "SPSS for researchers", weight: 1 }])).toBeGreaterThan(0);
  });
  it("tolerates a typo in longer words", () => {
    expect(scoreItem("litrature", [{ text: "Literature review", weight: 1 }])).toBeGreaterThan(0);
  });
});

describe("searchAll", () => {
  it("finds courses despite typos", () => {
    const titles = searchAll(state, "litrature search").courses.map((c) => c.title);
    expect(titles[0]).toMatch(/Literature Search/);
  });
  it("matches tools", () => {
    expect(searchAll(state, "smartpls").courses.some((c) => c.id === "c14")).toBe(true);
  });
  it("searches bundles, sessions and instructors too", () => {
    const r = searchAll(state, "vikram");
    expect(r.instructors.map((u) => u.id)).toContain("u-vikram");
    expect(searchAll(state, "starter").bundles.length).toBeGreaterThan(0);
    expect(searchAll(state, "questionnaire").sessions.length).toBeGreaterThan(0);
  });
  it("hides drafts and returns nothing for gibberish", () => {
    expect(searchAll(state, "python reproducible").courses).toHaveLength(0); // c16 is a draft
    expect(searchAll(state, "zzzzqqq").courses).toHaveLength(0);
  });
});
