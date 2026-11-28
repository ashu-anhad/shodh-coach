import { beforeEach, describe, expect, it, vi } from "vitest";

import { homeFor } from "~/config/navigation";
import { login } from "~/lib/services/auth";
import { activeEnrolment, membershipOf } from "~/lib/selectors";
import { resetDemo, store } from "~/lib/store";
import type { Role } from "~/lib/types";
import { DEMO_ACCOUNTS, DEMO_PASSWORD, USERS } from "./people";

vi.mock("~/lib/services/base", async (importOriginal) => ({ ...(await importOriginal<typeof import("~/lib/services/base")>()), delay: async () => {} }));

const ROLES: Role[] = ["learner", "instructor", "mentor", "ta", "support", "content_manager", "finance", "super_admin"];
beforeEach(() => resetDemo());

describe("demo accounts", () => {
  it("covers every role", () => {
    const covered = new Set(DEMO_ACCOUNTS.flatMap((a) => USERS.find((u) => u.id === a.id)!.roles));
    for (const r of ROLES) expect(covered.has(r), r).toBe(true);
  });

  it("points only at real users, once each", () => {
    expect(new Set(DEMO_ACCOUNTS.map((a) => a.id)).size).toBe(DEMO_ACCOUNTS.length);
    for (const a of DEMO_ACCOUNTS) expect(USERS.some((u) => u.id === a.id), a.id).toBe(true);
  });

  it("lets every account log in except the blocked one, and each lands somewhere sensible", async () => {
    for (const a of DEMO_ACCOUNTS) {
      const user = USERS.find((u) => u.id === a.id)!;
      if (user.status === "blocked") {
        await expect(login(user.email, DEMO_PASSWORD)).rejects.toMatchObject({ code: "account_blocked" });
        continue;
      }
      const home = homeFor(await login(user.email, DEMO_PASSWORD));
      expect(["/dashboard", "/onboarding", "/studio", "/admin"], `${a.id} -> ${home}`).toContain(home);
    }
  });

  it("gives the Premium member a membership and every published course", () => {
    const s = store.getState();
    expect(membershipOf(s.subscriptions, "u-premium")).toBeTruthy();
    const published = s.courses.filter((c) => c.status === "published");
    expect(published.every((c) => activeEnrolment(s.enrolments, "u-premium", c.id))).toBe(true);
  });
});
