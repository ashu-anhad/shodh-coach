import { z } from "zod";

import { AppError } from "~/lib/errors";
import type { CheckoutItem } from "~/lib/pricing";
import { route, type Ctx } from "../api";
import { deliverQueued } from "../auth/handlers";
import { clientIp, limit } from "../auth/rate";
import { resolveSessionUser } from "../auth/sessions";
import { loadEnv } from "../env";
import { mockProviders, paymentProvider } from "../providers";
import { certificatePdf, creditNotePdf, invoicePdf } from "./documents";
import * as membership from "./membership";
import { adminCommerce, myCommerce } from "./mine";
import * as orders from "./orders";
import * as refunds from "./refunds";

const id = z.string().regex(/^[\w-]{1,64}$/);
const item = z.union([
  z.object({ type: z.enum(["course", "bundle", "session", "mentoring"]), id }),
  z.object({ type: z.literal("membership"), id, billing: z.enum(["monthly", "annual"]) }),
]);
const items = z.array(item).min(1, "Your cart is empty.").max(20);
const couponCode = z.string().trim().max(40).optional();
const billing = z.object({ name: z.string().max(200), email: z.string().max(254), stateCode: z.string().max(4), address: z.string().max(500), gstin: z.string().max(20).optional(), acceptTerms: z.boolean() });
const me = (c: Ctx<unknown>) => c.user!.id;
const ip = (c: Ctx<unknown>) => clientIp(c.req);

/** Invoices, credit notes and certificates are always downloads, never shown inline. */
const pdf = ({ filename, data }: { filename: string; data: Buffer }) =>
  new Response(new Uint8Array(data), { headers: { "content-type": "application/pdf", "content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`, "x-content-type-options": "nosniff", "cache-control": "private, no-store" } });

export const commerceHandlers = {
  /** Anyone may price a cart; a logged-in buyer's ownership and coupon history are taken into account. Limited per address (coupon guessing). */
  quote: route({ body: z.object({ items: z.array(item).max(20), couponCode }) }, async (c) => {
    await limit(c.db, `quote:${ip(c)}`, 120, 60, new Date(), "Too many requests. Wait a minute and try again.");
    const user = await resolveSessionUser(c.req, c.db);
    return { quote: await orders.quoteFor(c.db, user?.id ?? null, c.body.items as CheckoutItem[], c.body.couponCode) };
  }),
  createOrder: route({ auth: true, body: z.object({ items, couponCode, billing }) }, async (c) => {
    await limit(c.db, `order:${me(c)}`, 20, 600, new Date(), "Too many orders in a short time. Wait a few minutes and try again.");
    const order = await orders.createOrder(c.db, me(c), { items: c.body.items as CheckoutItem[], couponCode: c.body.couponCode, billing: c.body.billing });
    await deliverQueued(c);
    return { order };
  }),
  pay: route({ auth: true }, async (c) => ({ checkout: await orders.startPayment(c.db, paymentProvider(), me(c), c.params.id) })),
  verify: route({ auth: true, body: z.object({ providerOrderId: z.string().min(1).max(64), providerPaymentId: z.string().min(1).max(64), signature: z.string().min(1).max(256) }) }, async (c) => {
    const order = await orders.confirmFromBrowser(c.db, paymentProvider(), me(c), c.params.id, c.body);
    await deliverQueued(c);
    return { order };
  }),
  refresh: route({ auth: true }, async (c) => {
    await limit(c.db, `refresh:${me(c)}`, 30, 60, new Date(), "Please wait a moment before checking again.");
    const order = await orders.refreshOwnOrder(c.db, paymentProvider(), me(c), c.params.id);
    await deliverQueued(c);
    return { order };
  }),
  requestRefund: route({ auth: true, body: z.object({ reason: z.string().max(2000), itemKeys: z.array(z.string().max(80)).max(20).optional() }) }, async (c) => {
    const refund = await refunds.requestRefund(c.db, me(c), c.params.id, c.body);
    await deliverQueued(c);
    return { refund };
  }),
  invoice: route({ auth: true }, async (c) => pdf(await invoicePdf(c.db, c.user!, c.params.id))),
  creditNote: route({ auth: true }, async (c) => pdf(await creditNotePdf(c.db, c.user!, c.params.id))),
  certificate: route({ auth: true }, async (c) => pdf(await certificatePdf(c.db, me(c), c.params.id, loadEnv().APP_URL))),
  mine: route({ auth: true }, async (c) => myCommerce(c.db, me(c))),
  autoRenew: route({ auth: true, body: z.object({ autoRenew: z.boolean() }) }, async (c) => {
    const subscription = await membership.setAutoRenew(c.db, me(c), c.body.autoRenew);
    await deliverQueued(c);
    return { subscription };
  }),

  /** Razorpay calls this. No login: the signature over the raw body is the proof. */
  webhook: route({}, async (c) => {
    const raw = await c.req.text();
    if (raw.length > 1_000_000) throw new AppError("too_large", "The request is too large.", 413);
    return orders.handleWebhook(c.db, paymentProvider(), raw, c.req.headers.get("x-razorpay-signature") ?? "", c.req.headers.get("x-razorpay-event-id"));
  }),

  /**
   * Development only, with the mock gateway: the payment window's three test outcomes. "success" returns what the real
   * checkout hands the browser (then confirmed through /verify), "failure" is declined, and "pending" is paid at the
   * gateway but nobody is told (a missed webhook), so "Check payment status" or the sweep finds it.
   */
  devPay: route({ auth: true, body: z.object({ outcome: z.enum(["success", "failure", "pending"]), method: z.enum(["upi", "card", "netbanking", "wallet"]) }) }, async (c) => {
    const env = loadEnv();
    if (env.PAYMENT_PROVIDER !== "mock" || env.NODE_ENV === "production") throw new AppError("not_found", "Not found.", 404);
    const gateway = mockProviders().payments;
    const { providerOrderId } = await orders.startPayment(c.db, gateway, me(c), c.params.id);
    if (c.body.outcome === "failure") {
      const { payment } = gateway.pay(providerOrderId, "failed", { method: c.body.method });
      await orders.failPayment(c.db, gateway.name, payment);
      return { order: await orders.orderFor(c.db, c.params.id, me(c)) };
    }
    const { payment, signature } = gateway.pay(providerOrderId, "captured", { method: c.body.method });
    if (c.body.outcome === "pending") {
      gateway.payments.set(payment.providerPaymentId, { ...payment, status: "authorized" });
      const order = await orders.confirmFromBrowser(c.db, gateway, me(c), c.params.id, { providerOrderId, providerPaymentId: payment.providerPaymentId, signature });
      gateway.payments.set(payment.providerPaymentId, payment); // the bank confirms later; only a status check or the sweep will notice
      return { order };
    }
    return { order: await orders.orderFor(c.db, c.params.id, me(c)), confirm: { providerOrderId, providerPaymentId: payment.providerPaymentId, signature } };
  }),

  // ---- Finance (FR-ADM-14..17) ----
  admin: route({ permission: ["order.view"] }, async (c) => adminCommerce(c.db)),
  resolvePayment: route({ permission: ["order.manage"], body: z.object({ note: z.string().max(500) }) }, async (c) => { await orders.resolveFlaggedPayment(c.db, me(c), c.params.id, c.body.note); return { ok: true }; }),
  reconcile: route({ permission: ["order.manage"] }, async (c) => { const order = await orders.adminReconcile(c.db, paymentProvider(), me(c), c.params.id); await deliverQueued(c); return { order }; }),
  resendInvoice: route({ permission: ["order.manage"] }, async (c) => { await orders.resendInvoice(c.db, me(c), c.params.id); await deliverQueued(c); return { ok: true }; }),
  offline: route({ permission: ["order.manage"], body: z.object({ email: z.string().max(254), items: z.array(z.object({ type: z.enum(["course", "bundle"]), id })).max(20), amountPaise: z.number().int().min(0).max(100_000_000), reference: z.string().max(120) }) }, async (c) => {
    const order = await orders.recordOfflinePayment(c.db, me(c), c.body);
    await deliverQueued(c);
    return { order };
  }),
  decideRefund: route({ permission: ["order.manage"], body: z.object({ approve: z.boolean(), note: z.string().max(2000).optional() }) }, async (c) => {
    const refund = await refunds.decideRefund(c.db, me(c), c.params.id, c.body.approve, c.body.note);
    await deliverQueued(c);
    return { refund };
  }),
  grantMembership: route({ permission: ["order.manage"], body: z.object({ email: z.string().max(254), planId: id, billing: z.enum(["monthly", "annual"]) }) }, async (c) => { await membership.adminGrantMembership(c.db, me(c), c.body); return { ok: true }; }),
  cancelSubscription: route({ permission: ["order.manage"], body: z.object({ immediately: z.boolean() }) }, async (c) => { await membership.adminCancelSubscription(c.db, me(c), c.params.id, c.body.immediately); return { ok: true }; }),
};
