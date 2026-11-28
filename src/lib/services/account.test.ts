import { beforeEach, describe, expect, it, vi } from "vitest";

import { mutate, resetDemo, store } from "../store";
import { login } from "./auth";
import { changePassword, completeOnboarding, exportMyData, markAllNotificationsRead, requestDeletion, cancelDeletion } from "./account";

const profile = {
  discipline: "Management", status: "year_1", stageId: 1, mode: "full_time" as const, institution: "Test University",
  methodology: "undecided" as const, tools: [], challenges: [], goals: [],
};

// Skip the fake network delay so the suite stays fast.
vi.mock("./base", async (importOriginal) => ({ ...(await importOriginal<typeof import("./base")>()), delay: async () => {} }));

beforeEach(() => resetDemo());

describe("account service", () => {
  it("requires a login", async () => {
    await expect(changePassword("a", "b")).rejects.toMatchObject({ code: "unauthenticated" });
  });

  it("changes the password only with the right current one", async () => {
    await login("priya@demo.oneacademy.in", "Demo@12345");
    await expect(changePassword("nope", "Better-pass-77")).rejects.toMatchObject({ code: "wrong_password" });
    await changePassword("Demo@12345", "Better-pass-77");
    expect(store.getState().users.find((u) => u.id === "u-priya")?.password).toBe("Better-pass-77");
  });

  it("completes onboarding and validates the mobile number", async () => {
    await login("priya@demo.oneacademy.in", "Demo@12345");
    await expect(completeOnboarding({ mobile: "123", profile })).rejects.toMatchObject({ code: "invalid_mobile" });
    await completeOnboarding({ mobile: "98765 43210", profile });
    const u = store.getState().users.find((x) => x.id === "u-priya")!;
    expect(u.onboarded).toBe(true);
    expect(u.mobile).toBe("9876543210");
  });

  it("exports data without the password", async () => {
    await login("priya@demo.oneacademy.in", "Demo@12345");
    const { json } = await exportMyData();
    expect(json).toContain("priya@demo.oneacademy.in");
    expect(json).not.toContain("Demo@12345");
  });

  it("requests and cancels deletion", async () => {
    await login("priya@demo.oneacademy.in", "Demo@12345");
    await requestDeletion();
    expect(store.getState().users.find((u) => u.id === "u-priya")?.deletionRequestedAt).toBeTruthy();
    await cancelDeletion();
    expect(store.getState().users.find((u) => u.id === "u-priya")?.deletionRequestedAt).toBeUndefined();
  });

  it("marks only my notifications read", async () => {
    mutate((d) => {
      d.notifications.push({ id: "n-other", userId: "u-rajesh", category: "account", title: "Hello", body: "Hi", createdAt: "2026-11-01T00:00:00.000Z", read: false });
    });
    await login("priya@demo.oneacademy.in", "Demo@12345");
    markAllNotificationsRead();
    const { notifications } = store.getState();
    expect(notifications.filter((n) => n.userId === "u-priya").every((n) => n.read)).toBe(true);
    expect(notifications.some((n) => n.userId !== "u-priya" && !n.read)).toBe(true);
  });
});
