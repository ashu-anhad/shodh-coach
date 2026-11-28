import { beforeEach, describe, expect, it, vi } from "vitest";

import { resetDemo, store } from "../store";
import { acceptPolicies, forgotPassword, login, loginWithGoogle, requestOtp, resetPassword, signup, verifyEmail, verifyOtp } from "./auth";

// Skip the fake network delay so the suite stays fast.
vi.mock("./base", async (importOriginal) => ({ ...(await importOriginal<typeof import("./base")>()), delay: async () => {} }));

const input = {
  fullName: "Test Scholar", email: "Test.Scholar@Example.in", password: "a-very-long-passphrase",
  acceptTerms: true, acceptPrivacy: true, acceptIntegrity: true, marketingOptIn: false,
};
const state = () => store.getState();

beforeEach(() => resetDemo());

describe("signup", () => {
  it("creates a learner, logs them in and sends a verification email", async () => {
    const user = await signup(input);
    expect(user.roles).toEqual(["learner"]);
    expect(user.emailVerified).toBe(false);
    expect(state().sessionUserId).toBe(user.id);
    expect(state().mailbox[0].subject).toMatch(/verify/i);
  });
  it("needs all three policy consents", async () => {
    await expect(signup({ ...input, acceptIntegrity: false })).rejects.toMatchObject({ code: "consent_required" });
  });
  it("rejects weak passwords", async () => {
    await expect(signup({ ...input, password: "short" })).rejects.toMatchObject({ code: "weak_password" });
    await expect(signup({ ...input, password: "password123" })).rejects.toMatchObject({ code: "weak_password" });
  });
  it("rejects a duplicate email, ignoring case", async () => {
    await signup(input);
    await expect(signup({ ...input, email: "test.scholar@example.in" })).rejects.toMatchObject({ code: "email_taken" });
  });
});

describe("login", () => {
  it("accepts a demo account and starts a session", async () => {
    const user = await login("PRIYA@demo.shodhcoach.in", "Demo@12345");
    expect(state().sessionUserId).toBe(user.id);
  });
  it("gives the same error for a wrong password and an unknown email", async () => {
    const wrong = await login("priya@demo.shodhcoach.in", "nope").catch((e) => e);
    const unknown = await login("nobody@example.in", "nope").catch((e) => e);
    expect(wrong.message).toBe(unknown.message);
    expect(wrong.code).toBe("invalid_credentials");
  });
  it("refuses a blocked account", async () => {
    const mutate = (await import("../store")).mutate;
    mutate((d) => { d.users.find((u) => u.id === "u-priya")!.status = "blocked"; });
    await expect(login("priya@demo.shodhcoach.in", "Demo@12345")).rejects.toMatchObject({ code: "account_blocked" });
  });
  it("moves the anonymous cart into the user's cart", async () => {
    const { mutate } = await import("../store");
    mutate((d) => { d.carts.anon = [{ type: "course", id: "c01" }]; });
    const user = await login("priya@demo.shodhcoach.in", "Demo@12345");
    expect(state().carts[user.id]).toContainEqual({ type: "course", id: "c01" });
    expect(state().carts.anon).toBeUndefined();
  });
});

describe("email verification", () => {
  it("verifies once, then the link is spent", async () => {
    await signup(input);
    const token = state().tokens.find((t) => t.kind === "verify_email")!.token;
    expect((await verifyEmail(token)).emailVerified).toBe(true);
    await expect(verifyEmail(token)).rejects.toMatchObject({ code: "invalid_token" });
  });
  it("rejects an unknown token", async () => {
    await expect(verifyEmail("nonsense")).rejects.toMatchObject({ code: "invalid_token" });
  });
});

describe("password reset", () => {
  it("sets a new password and spends the link", async () => {
    await forgotPassword("priya@demo.shodhcoach.in");
    const token = state().tokens.find((t) => t.kind === "reset_password")!.token;
    await resetPassword(token, "a-brand-new-passphrase");
    await expect(login("priya@demo.shodhcoach.in", "a-brand-new-passphrase")).resolves.toBeTruthy();
    await expect(resetPassword(token, "another-new-passphrase")).rejects.toMatchObject({ code: "invalid_token" });
  });
  it("keeps the link usable after a weak password", async () => {
    await forgotPassword("priya@demo.shodhcoach.in");
    const token = state().tokens.find((t) => t.kind === "reset_password")!.token;
    await expect(resetPassword(token, "weak")).rejects.toMatchObject({ code: "weak_password" });
    await expect(resetPassword(token, "a-strong-enough-passphrase")).resolves.toBeUndefined();
  });
  it("says nothing about unknown emails", async () => {
    await expect(forgotPassword("nobody@example.in")).resolves.toBeUndefined();
    expect(state().mailbox).toHaveLength(0);
  });
});

describe("mobile OTP", () => {
  it("logs in with the code from the mock SMS", async () => {
    await requestOtp("9820012345");
    const code = state().mailbox[0].body.match(/\d{6}/)![0];
    expect((await verifyOtp("9820012345", code)).id).toBe("u-priya");
  });
  it("rejects a wrong code and an unknown number", async () => {
    await requestOtp("9820012345");
    await expect(verifyOtp("9820012345", "000000")).rejects.toMatchObject({ code: "invalid_otp" });
    await expect(requestOtp("9000000000")).rejects.toMatchObject({ code: "mobile_not_found" });
  });
});

describe("google sign-in", () => {
  it("links an existing account by email", async () => {
    const { user, isNew } = await loginWithGoogle({ sub: "g1", email: "priya@demo.shodhcoach.in", name: "Priya Menon" });
    expect(isNew).toBe(false);
    expect(user.id).toBe("u-priya");
  });
  it("creates a new user who must accept the policies first", async () => {
    const { user, isNew } = await loginWithGoogle({ sub: "g2", email: "ananth@gmail.com", name: "Ananth Krishnan" });
    expect(isNew).toBe(true);
    expect(user.policiesAccepted).toBe(false);
    await expect(acceptPolicies({ terms: true, privacy: true, integrity: false, marketing: false })).rejects.toMatchObject({ code: "consent_required" });
    await acceptPolicies({ terms: true, privacy: true, integrity: true, marketing: false });
    expect(state().users.find((u) => u.id === user.id)!.policiesAccepted).toBe(true);
  });
});
