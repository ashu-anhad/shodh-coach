import { describe, expect, it } from "vitest";

import { parseYouTubeId, scrambleId, unscrambleId } from "./youtube";

const ID = "aBc_123-xYz";

describe("parseYouTubeId", () => {
  it("reads every kind of YouTube link", () => {
    for (const link of [
      ID, `https://www.youtube.com/watch?v=${ID}`, `https://youtube.com/watch?feature=share&v=${ID}&t=42`, `youtube.com/watch?v=${ID}`,
      `https://youtu.be/${ID}`, `https://youtu.be/${ID}?si=abc`, `https://www.youtube.com/live/${ID}?feature=shared`, `https://m.youtube.com/watch?v=${ID}`,
      `https://www.youtube.com/shorts/${ID}`, `https://www.youtube.com/embed/${ID}`, `https://www.youtube-nocookie.com/embed/${ID}`, `https://studio.youtube.com/video/${ID}/edit`,
      `  https://youtu.be/${ID}  `,
    ]) expect(parseYouTubeId(link), link).toBe(ID);
  });
  it("refuses anything that is not a YouTube video", () => {
    for (const bad of ["", "hello", "https://vimeo.com/123456789", `https://www.youtube.com/channel/UC${ID}`, "https://www.youtube.com/watch?v=short", `https://evil.com/watch?v=${ID}`, "https://youtu.be/", "javascript:alert(1)"]) {
      expect(parseYouTubeId(bad), bad).toBeNull();
    }
  });
});

describe("scrambled ids", () => {
  it("round-trips and does not show the id", () => {
    const v = scrambleId(ID);
    expect(v).not.toContain(ID);
    expect(unscrambleId(v)).toBe(ID);
    expect(unscrambleId("not-valid")).toBeNull();
  });
});
