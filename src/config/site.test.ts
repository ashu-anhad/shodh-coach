import { describe, expect, it } from "vitest";

import { whatsappLink } from "./site";

describe("WhatsApp link", () => {
  it("adds India's code to a 10-digit number and keeps only digits", () => {
    expect(whatsappLink("8896522295")).toMatch(/^https:\/\/wa\.me\/918896522295\?text=/);
    expect(whatsappLink("+91 88965 22295")).toMatch(/^https:\/\/wa\.me\/918896522295\?/);
    expect(whatsappLink("098965 22295")).toMatch(/^https:\/\/wa\.me\/919896522295\?/);
  });
  it("hides the button when no usable number is set", () => {
    expect(whatsappLink("")).toBeNull();
    expect(whatsappLink("12345")).toBeNull();
  });
});
