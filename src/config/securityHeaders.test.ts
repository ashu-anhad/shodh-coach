import { describe, expect, it } from "vitest";

import { contentSecurityPolicy, securityHeaders } from "./securityHeaders";

const directive = (csp: string, name: string) => csp.split("; ").find((d) => d.startsWith(`${name} `)) ?? "";

describe("security headers", () => {
  it("locks down framing, plugins, base URL and form targets", () => {
    const csp = contentSecurityPolicy(false);
    expect(directive(csp, "frame-ancestors")).toBe("frame-ancestors 'none'");
    expect(directive(csp, "object-src")).toBe("object-src 'none'");
    expect(directive(csp, "base-uri")).toBe("base-uri 'self'");
    expect(directive(csp, "form-action")).toBe("form-action 'self'");
    expect(csp).toContain("upgrade-insecure-requests");
  });

  it("allows eval and the reload socket only in development", () => {
    expect(directive(contentSecurityPolicy(false), "script-src")).not.toContain("'unsafe-eval'");
    expect(directive(contentSecurityPolicy(true), "script-src")).toContain("'unsafe-eval'");
    expect(directive(contentSecurityPolicy(false), "connect-src")).not.toContain("ws:");
  });

  it("lets Razorpay Checkout and Mux video work", () => {
    const csp = contentSecurityPolicy(false);
    expect(directive(csp, "script-src")).toContain("https://checkout.razorpay.com");
    expect(directive(csp, "frame-src")).toContain("https://*.razorpay.com");
    expect(directive(csp, "media-src")).toContain("https://*.mux.com");
    expect(directive(csp, "connect-src")).toContain("https://storage.googleapis.com");
  });

  it("sends HSTS in production only", () => {
    expect(securityHeaders(false).find((h) => h.key === "Strict-Transport-Security")?.value).toMatch(/max-age=\d{8}/);
    expect(securityHeaders(true).some((h) => h.key === "Strict-Transport-Security")).toBe(false);
  });
});
