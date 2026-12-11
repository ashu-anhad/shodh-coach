"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useMemo, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { z } from "zod";

import { OrderSummary } from "~/components/commerce/OrderSummary";
import { PayModal } from "~/components/commerce/PayModal";
import { PageHeader } from "~/components/layout/PageHeader";
import { PageTitle } from "~/components/layout/PageTitle";
import { Button } from "~/components/ui/Button";
import { EmptyState } from "~/components/ui/EmptyState";
import { FormField } from "~/components/ui/FormField";
import { Checkbox, Input, Select, Textarea } from "~/components/ui/fields";
import { FormSection } from "~/components/ui/FormParts";
import { STATES } from "~/data/taxonomy";
import { removeFromCart, useCart } from "~/lib/cart";
import { useAppState, useCurrentUser } from "~/lib/hooks";
import { type CheckoutItem, GSTIN_PATTERN, gstRegistered } from "~/lib/pricing";
import { errorMessage } from "~/lib/services/base";
import { createOrder } from "~/lib/services/orders";
import { useNow } from "~/lib/useNow";
import { useQuote } from "~/lib/useQuote";
import type { Order } from "~/lib/types";
import { SectionHeading } from "~/components/ui/Section";

const schema = z.object({
  name: z.string().min(2, "Enter the billing name."),
  email: z.email("Enter a valid email address."),
  stateCode: z.string().min(1, "Choose your state. It decides how GST is shown."),
  address: z.string().min(5, "Enter your billing address."),
  gstin: z.string().refine((v) => !v.trim() || GSTIN_PATTERN.test(v.trim().toUpperCase()), "That GSTIN doesn't look right. It has 15 characters, for example 27AAAAA0000A1Z5."),
  acceptTerms: z.boolean().refine((v) => v, "Accept the Terms and the Refund policy to continue."),
});
type Values = z.infer<typeof schema>;

function Checkout() {
  const router = useRouter();
  const params = useSearchParams();
  const { user } = useCurrentUser();
  const { items: cartItems } = useCart();
  const app = useAppState((s) => s);
  const now = useNow(60_000);
  const [couponInput, setCouponInput] = useState(params.get("coupon") ?? "");
  const [coupon, setCoupon] = useState(params.get("coupon") ?? "");
  const [error, setError] = useState("");
  const [order, setOrder] = useState<Order | null>(null);
  const [payOpen, setPayOpen] = useState(false);

  const plan = params.get("plan");
  const buy = params.get("buy"); // "Buy now": one item, the cart is left alone
  const direct = !!plan || !!buy;
  const items: CheckoutItem[] = useMemo(() => {
    if (plan) return [{ type: "membership", id: plan, billing: params.get("billing") === "annual" ? "annual" : "monthly" }];
    if (buy) {
      const [type, id] = buy.split(":");
      if ((type === "course" || type === "bundle" || type === "session") && id) return [{ type, id }];
    }
    return cartItems;
  }, [plan, buy, params, cartItems]);
  const q = useQuote(user?.id ?? null, items, coupon || undefined, now);

  const last = app.orders.filter((o) => o.userId === user?.id).at(-1)?.billing;
  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { name: last?.name ?? user?.fullName ?? "", email: last?.email ?? user?.email ?? "", stateCode: last?.stateCode ?? "", address: last?.address ?? "", gstin: last?.gstin ?? "", acceptTerms: false },
  });
  const stateCode = useWatch({ control: form.control, name: "stateCode" });
  const free = q.totalPaise === 0;

  const submit = async (v: Values) => {
    setError("");
    try {
      const created = await createOrder({ items, couponCode: coupon || undefined, billing: { name: v.name, email: v.email, stateCode: v.stateCode, address: v.address, gstin: v.gstin.trim() || undefined, acceptTerms: v.acceptTerms } });
      if (created.status === "paid") router.push(`/checkout/${created.orderNo}/status`);
      else {
        setOrder(created);
        setPayOpen(true);
      }
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  if (q.lines.length === 0 && !order) {
    return <EmptyState title="Nothing to check out" description={q.notices[0] ?? "Your cart is empty."} action={<Button href="/courses">Browse courses</Button>} />;
  }

  return (
    <>
      <PageTitle>Checkout</PageTitle>
      <PageHeader title="Checkout" description="Check your order, add billing details, then pay." />
      <div className="grid gap-8 lg:grid-cols-[1fr_24rem]">
        <form noValidate className="grid gap-4" onSubmit={form.handleSubmit(submit)} aria-label="Billing details">
          {!user?.emailVerified && <p role="alert" className="rounded-md bg-warning-50 p-3 text-sm">Verify your email before buying. Use “Resend email” in the banner above.</p>}
          {error && <p role="alert" className="rounded-xl bg-danger-50 p-3 text-sm text-danger-800">{error}</p>}
          <SectionHeading icon="receipt" tone="teal" title="Billing details" description="Printed on your invoice." />
          <FormSection icon="user" tone="teal" title="Who is paying">
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField control={form.control} name="name" label="Name">{(f) => <Input autoComplete="name" {...f} />}</FormField>
              <FormField control={form.control} name="email" label="Email for the invoice">{(f) => <Input type="email" autoComplete="email" {...f} />}</FormField>
            </div>
            {gstRegistered(app.settings.tax) && <FormField control={form.control} name="gstin" label="GSTIN (optional)" hint="Add it for a business invoice.">{(f) => <Input autoCapitalize="characters" {...f} />}</FormField>}
          </FormSection>
          <FormSection icon="home" tone="marigold" title="Billing address">
          <FormField control={form.control} name="stateCode" label="State" hint={gstRegistered(app.settings.tax) ? "Decides CGST and SGST (same state) or IGST." : "Printed on your bill as the place of supply."}>{(f) => <Select placeholder="Choose your state" options={STATES.map((s) => ({ value: s.code, label: s.name }))} {...f} />}</FormField>
          <FormField control={form.control} name="address" label="Address">{(f) => <Textarea rows={3} autoComplete="street-address" {...f} />}</FormField>
          </FormSection>
          <FormSection icon="shield" tone="rose" title="Terms">
          <FormField control={form.control} name="acceptTerms" label="Terms">
            {(f) => <Checkbox checked={f.value} onChange={(e) => f.onChange(e.target.checked)} onBlur={f.onBlur} name={f.name} error={f.error} label={<>I accept the <Link className="underline" href="/legal/terms" target="_blank">Terms of use</Link> and the <Link className="underline" href="/legal/refund" target="_blank">Refund policy</Link></>} />}
          </FormField>
          </FormSection>
          <Button type="submit" size="lg" loading={form.formState.isSubmitting} className="self-start">{free ? "Complete enrolment" : "Place order and pay"}</Button>
        </form>

        <aside aria-label="Order summary" className="h-fit rounded-2xl border border-neutral-200 bg-white p-5 shadow-sm lg:sticky lg:top-24">
          <SectionHeading icon="receipt" tone="marigold" title="Your order" className="mb-4" />
          {q.notices.length > 0 && <ul role="status" className="mb-3 grid gap-1 rounded-md bg-warning-50 p-3 text-sm">{q.notices.map((n) => <li key={n}>{n}</li>)}</ul>}
          <OrderSummary lines={q.lines} subtotalPaise={q.subtotalPaise} discountPaise={q.discountPaise} totalPaise={q.totalPaise} couponCode={q.coupon?.code} buyerStateCode={stateCode || undefined} sellerStateCode={app.settings.tax.stateCode} onRemove={direct ? undefined : (l) => removeFromCart({ type: l.type as "course" | "bundle" | "session", id: l.id })} />
          <form className="mt-4 grid gap-2 border-t border-neutral-200 pt-4" onSubmit={(e) => { e.preventDefault(); setCoupon(couponInput.trim().toUpperCase()); }}>
            <Input label="Coupon code" value={couponInput} onChange={(e) => setCouponInput(e.target.value)} error={q.couponError?.message} hint={q.coupon ? `${q.coupon.code} applied` : undefined} />
            <div className="flex gap-2"><Button type="submit" variant="secondary" size="sm">Apply</Button>{coupon && <Button type="button" variant="ghost" size="sm" onClick={() => { setCoupon(""); setCouponInput(""); }}>Remove</Button>}</div>
          </form>
        </aside>
      </div>
      {order && <PayModal order={order} open={payOpen} onClose={() => { setPayOpen(false); router.push(`/checkout/${order.orderNo}/status`); }} onDone={(o) => router.push(`/checkout/${o.orderNo}/status`)} />}
    </>
  );
}

export default function CheckoutPage() {
  return <Suspense fallback={null}><Checkout /></Suspense>;
}
