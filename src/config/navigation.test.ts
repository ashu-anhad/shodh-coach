import { describe, expect, it } from "vitest";

import { safeNext } from "./navigation";

describe("safeNext", () => {
  it("keeps same-site paths with their query and fragment", () => {
    expect(safeNext("/courses/thesis?tab=reviews#top")).toBe("/courses/thesis?tab=reviews#top");
  });
  it.each(["//evil.test", "/\\evil.test", "/\t/evil.test", "/\n/evil.test", "/%0a", "https://evil.test", "javascript:alert(1)", "", null])("refuses %j", (next) => {
    const out = safeNext(next as string | null, "/home");
    expect(new URL(out, "https://app.test").origin).toBe("https://app.test");
  });
  it("falls back for tab and newline tricks", () => {
    expect(safeNext("/\t/evil.test", "/home")).toBe("/home");
    expect(safeNext("/\\/evil.test", "/home")).toBe("/home");
  });
});
