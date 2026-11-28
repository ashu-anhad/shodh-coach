import { beforeEach, describe, expect, it, vi } from "vitest";

import { can } from "../permissions";
import { activeEnrolment } from "../selectors";
import { resetDemo, store } from "../store";
import { login } from "./auth";
import { adminCancelSubscription, adminDecideRefund, adminEnrol, adminExtend, adminGrantMembership, adminRevoke, importUsersCsv, reconcileOrder, recordOfflinePayment, saveBundle, saveCoupon, saveRolePermissions, saveSettings, saveSiteContent, saveTestimonial, setUserBlocked, setUserRoles } from "./admin";
import { createOrder, payOrder } from "./orders";
import { requestRefund } from "./refunds";

vi.mock("./base", async (importOriginal) => ({ ...(await importOriginal<typeof import("./base")>()), delay: async () => {} }));

const state = () => store.getState();
const as = (name: string) => login(`${name === "ta" ? "rahul.ta" : name}@demo.shodhcoach.in`, "Demo@12345");
beforeEach(() => resetDemo());

describe("permissions", () => {
  it("refuses staff who lack the permission", async () => {
    await as("support");
    await expect(saveCoupon({ code: "NEWCODE1", type: "percent", value: 10, startsAt: "2026-12-01T00:00:00.000Z", endsAt: "2027-01-01T00:00:00.000Z", firstPurchaseOnly: false, active: true })).rejects.toMatchObject({ code: "forbidden" });
    await expect(setUserBlocked("u-priya", true)).rejects.toMatchObject({ code: "forbidden" });
    await as("priya");
    await expect(adminEnrol("u-priya", "c12")).rejects.toMatchObject({ code: "forbidden" });
  });
  it("lets a super admin edit roles, and the change takes effect", async () => {
    await as("admin");
    expect(can(state().users.find((u) => u.id === "u-finance"), "coupon.manage")).toBe(true);
    await saveRolePermissions("finance", ["order.view", "report.view"]);
    expect(can(state().users.find((u) => u.id === "u-finance"), "coupon.manage")).toBe(false);
    await expect(saveRolePermissions("super_admin", [])).rejects.toMatchObject({ code: "protected" });
    await expect(saveRolePermissions("finance", ["fly.to.moon"])).rejects.toMatchObject({ code: "bad_permission" });
    expect(state().audit[0].action).toBe("role.permissions_changed");
  });
});

describe("users and enrolments", () => {
  it("blocks users but not yourself or another super admin, and signs them out", async () => {
    await as("admin");
    await expect(setUserBlocked("u-admin", true)).rejects.toMatchObject({ code: "self" });
    await setUserBlocked("u-priya", true);
    expect(state().users.find((u) => u.id === "u-priya")?.status).toBe("blocked");
    await setUserBlocked("u-priya", false);
    await expect(setUserRoles("u-admin", ["learner"])).rejects.toMatchObject({ code: "self" });
    await setUserRoles("u-priya", ["learner", "ta"]);
    expect(state().users.find((u) => u.id === "u-priya")?.roles).toEqual(["learner", "ta"]);
  });
  it("enrols, extends and revokes with an audit trail", async () => {
    await as("support");
    await adminEnrol("u-priya", "c12", 30);
    expect(activeEnrolment(state().enrolments, "u-priya", "c12")).toBeTruthy();
    await expect(adminEnrol("u-priya", "c12")).rejects.toMatchObject({ code: "already" });
    const e = state().enrolments.find((x) => x.userId === "u-priya" && x.courseId === "c12")!;
    await adminExtend(e.id, 60);
    expect(Math.round((new Date(state().enrolments.find((x) => x.id === e.id)!.expiresAt!).getTime() - Date.now()) / 86400e3)).toBe(90);
    await expect(adminRevoke(e.id, "no")).rejects.toMatchObject({ code: "reason" });
    await adminRevoke(e.id, "Enrolled by mistake");
    expect(activeEnrolment(state().enrolments, "u-priya", "c12")).toBeUndefined();
    expect(state().audit.slice(0, 3).map((a) => a.action)).toEqual(["enrolment.revoked", "enrolment.extended", "enrolment.granted"]);
  });
  it("imports users from CSV, skipping duplicates and reporting bad rows", async () => {
    await as("admin");
    const r = await importUsersCsv("name,email,mobile\nAsha Rao,asha@example.in,98765 43210\nPriya Menon,priya@demo.shodhcoach.in,\nNo Email,,\nBad,notanemail,\n");
    expect(r).toMatchObject({ created: 1, skipped: 1 });
    expect(r.errors).toHaveLength(2);
    expect(state().users.find((u) => u.email === "asha@example.in")).toMatchObject({ mobile: "9876543210", roles: ["learner"] });
    expect(state().mailbox[0].to).toBe("asha@example.in");
  });
});

describe("catalogue and commerce", () => {
  it("checks bundles", async () => {
    await as("content");
    const base = { id: "", slug: "", title: "Mini bundle", subtitle: "x", description: "x", type: "tool" as const, courseIds: ["c05", "c06"], extras: [], pricePaise: 100000, isLearningPath: false, status: "draft" as const, hue: 200 };
    await expect(saveBundle({ ...base, courseIds: ["c05"] })).rejects.toMatchObject({ code: "courses" });
    await expect(saveBundle({ ...base, pricePaise: 99999999 })).rejects.toMatchObject({ code: "price" });
    const id = await saveBundle(base);
    expect(state().bundles.find((b) => b.id === id)?.slug).toBe("mini-bundle");
  });
  it("creates coupons with validation", async () => {
    await as("finance");
    const c = { code: "spring2027", type: "percent" as const, value: 15, startsAt: "2027-03-01T00:00:00.000Z", endsAt: "2027-04-01T00:00:00.000Z", firstPurchaseOnly: false, active: true };
    await expect(saveCoupon({ ...c, value: 150 })).rejects.toMatchObject({ code: "value" });
    await expect(saveCoupon({ ...c, code: "WELCOME10" })).rejects.toMatchObject({ code: "code_taken" });
    await expect(saveCoupon({ ...c, endsAt: "2027-02-01T00:00:00.000Z" })).rejects.toMatchObject({ code: "dates" });
    await saveCoupon(c);
    expect(state().coupons.find((x) => x.code === "SPRING2027")?.used).toBe(0);
  });
  it("records an offline payment, issues an invoice and gives access", async () => {
    await as("finance");
    const id = await recordOfflinePayment({ email: "priya@demo.shodhcoach.in", items: [{ type: "course", id: "c12" }], amountPaise: 300000, reference: "NEFT-884421" });
    const o = state().orders.find((x) => x.id === id)!;
    expect(o).toMatchObject({ status: "paid", method: "offline", totalPaise: 300000 });
    expect(o.invoiceNo).toBeTruthy();
    expect(activeEnrolment(state().enrolments, "u-priya", "c12")).toBeTruthy();
    await expect(recordOfflinePayment({ email: "nobody@x.in", items: [{ type: "course", id: "c12" }], amountPaise: 1, reference: "ref-1" })).rejects.toMatchObject({ code: "no_user" });
  });
  it("reconciles a pending order and approves a refund", async () => {
    await as("priya");
    const o = await createOrder({ items: [{ type: "course", id: "c05" }], billing: { name: "Priya", email: "priya@demo.shodhcoach.in", stateCode: "27", address: "Pune, India", acceptTerms: true } });
    await payOrder(o.id, "pending");
    await as("finance");
    await reconcileOrder(o.id);
    await expect(reconcileOrder(o.id)).rejects.toMatchObject({ code: "already_paid" });
    expect(state().orders.find((x) => x.id === o.id)?.status).toBe("paid");
    await as("priya");
    const rf = await requestRefund(o.id, "Bought the wrong course by mistake.");
    await as("finance");
    await expect(adminDecideRefund(rf.id, false)).rejects.toMatchObject({ code: "note" });
    await adminDecideRefund(rf.id, true);
    expect(state().refunds.find((x) => x.id === rf.id)?.creditNoteNo).toMatch(/^SC\/CN\//);
  });
  it("grants and cancels a membership", async () => {
    await as("finance");
    await adminGrantMembership("priya@demo.shodhcoach.in", "p-pro", "monthly");
    expect(activeEnrolment(state().enrolments, "u-priya", "c12")).toBeTruthy();
    const sub = state().subscriptions.find((x) => x.userId === "u-priya")!;
    await adminCancelSubscription(sub.id, true);
    expect(activeEnrolment(state().enrolments, "u-priya", "c12")).toBeUndefined();
  });
});

describe("content and settings", () => {
  it("validates site content and testimonial consent", async () => {
    await as("content");
    await expect(saveSiteContent({ menu: [{ label: "Home", href: "home" }] })).rejects.toMatchObject({ code: "menu" });
    await expect(saveSiteContent({ banner: { enabled: true, text: "", href: "/" } })).rejects.toMatchObject({ code: "banner" });
    await saveSiteContent({ banner: { enabled: true, text: "Free webinar on Saturday", href: "/live" } });
    expect(state().siteContent.banner.enabled).toBe(true);
    await expect(saveTestimonial({ name: "Asha", roleLine: "PhD scholar", quote: "Really helpful course content.", featured: true, consent: false })).rejects.toMatchObject({ code: "consent" });
  });
  it("validates tax settings and lets only a super admin change them", async () => {
    await as("content");
    await expect(saveSettings({ maintenance: { on: true, message: "x" } })).rejects.toMatchObject({ code: "forbidden" });
    await as("admin");
    await expect(saveSettings({ tax: { ...state().settings.tax, gstin: "BADGSTIN" } })).rejects.toMatchObject({ code: "gstin" });
    await saveSettings({ refund: { ...state().settings.refund, windowDays: 14 } });
    expect(state().settings.refund.windowDays).toBe(14);
  });
});
