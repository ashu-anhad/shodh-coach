import { describe, expect, it } from "vitest";

import { checkCourseAction, checkCourseDelete, mayDo, nextStatus } from "./courseLifecycle";

const manager = { manage: true, team: false };
const instructor = { manage: false, team: true };
const stranger = { manage: false, team: false };
const unused = { enrolments: 0, orders: 0, certificates: 0, bundles: 0 };

describe("course lifecycle", () => {
  it("gives managers a direct publish and instructors the review path", () => {
    expect(mayDo("draft", "publish", manager)).toBe(true);
    expect(mayDo("draft", "submit", manager)).toBe(false); // they publish instead
    expect(mayDo("draft", "publish", instructor)).toBe(false);
    expect(mayDo("draft", "submit", instructor)).toBe(true);
    expect(mayDo("in_review", "withdraw", instructor)).toBe(true);
    expect(mayDo("in_review", "approve", instructor)).toBe(false);
    expect(mayDo("draft", "submit", stranger)).toBe(false);
  });
  it("has a way out of every status", () => {
    expect(mayDo("unlisted", "publish", manager)).toBe(true);
    expect(mayDo("archived", "restore", manager)).toBe(true);
    expect(nextStatus("restore")).toBe("draft");
    expect(nextStatus("unpublish")).toBe("unlisted");
    for (const s of ["draft", "in_review", "published", "unlisted"] as const) expect(mayDo(s, "archive", manager)).toBe(true);
    expect(mayDo("archived", "archive", manager)).toBe(false);
  });
  it("explains refusals", () => {
    expect(() => checkCourseAction("published", "submit", instructor)).toThrow(/Only a draft/);
    expect(() => checkCourseAction("draft", "publish", instructor)).toThrow(/content manager/);
    expect(() => checkCourseAction("draft", "publish", manager, { problems: ["Add a title."] })).toThrow(/Not ready yet: Add a title/);
    expect(() => checkCourseAction("in_review", "reject", manager, { note: "no" })).toThrow(/what to fix/);
    expect(() => checkCourseAction("in_review", "reject", manager, { note: "Add a preview lesson." })).not.toThrow();
  });
  it("deletes only unused drafts, and archived courses for managers", () => {
    expect(() => checkCourseDelete("draft", instructor, unused)).not.toThrow();
    expect(() => checkCourseDelete("published", manager, unused)).toThrow(/Archive it first/);
    expect(() => checkCourseDelete("archived", instructor, unused)).toThrow(/Only a draft/);
    expect(() => checkCourseDelete("archived", manager, unused)).not.toThrow();
    expect(() => checkCourseDelete("draft", manager, { ...unused, enrolments: 1 })).toThrow(/only be archived/);
    expect(() => checkCourseDelete("draft", manager, { ...unused, bundles: 1 })).toThrow(/bundle/);
    expect(() => checkCourseDelete("draft", stranger, unused)).toThrow(/your own/);
  });
});
