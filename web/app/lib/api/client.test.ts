import { afterEach, describe, expect, it, vi } from "vitest";

import { api, CSRF_HEADER, readCookie } from "./client";

function clearCookies() {
  for (const c of document.cookie.split(";")) {
    const name = c.split("=")[0].trim();
    if (name) document.cookie = `${name}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/`;
  }
}

describe("readCookie", () => {
  it("finds a cookie among others and decodes it", () => {
    expect(readCookie("oa_csrf", "a=1; oa_csrf=tok%3D%3D; b=2")).toBe("tok==");
    expect(readCookie("missing", "a=1")).toBeNull();
  });
});

describe("api client", () => {
  afterEach(() => {
    clearCookies();
  });

  function stubFetch() {
    const fetchMock = vi.fn(
      async (_req: Request) =>
        new Response(JSON.stringify({ status: "ok" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
    );
    return fetchMock;
  }

  it("adds X-CSRF-Token from the oa_csrf cookie on unsafe methods", async () => {
    document.cookie = "oa_csrf=secret-token; path=/";
    const fetchMock = stubFetch();
    // @ts-expect-error no POST endpoints exist yet; the middleware applies to any path
    await api.POST("/api/anything", { body: {}, fetch: fetchMock });
    const req = fetchMock.mock.calls[0][0];
    expect(req.method).toBe("POST");
    expect(req.headers.get(CSRF_HEADER)).toBe("secret-token");
    expect(req.credentials).toBe("include");
  });

  it("does not add the CSRF header on GET", async () => {
    document.cookie = "oa_csrf=secret-token; path=/";
    const fetchMock = stubFetch();
    const { data } = await api.GET("/api/health", { fetch: fetchMock });
    expect(data).toEqual({ status: "ok" });
    expect(fetchMock.mock.calls[0][0].headers.get(CSRF_HEADER)).toBeNull();
  });
});
