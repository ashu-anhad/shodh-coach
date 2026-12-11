"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";

import { PageHeader } from "~/components/layout/PageHeader";
import { PageTitle } from "~/components/layout/PageTitle";
import { Icon } from "~/components/layout/Icon";
import { Badge } from "~/components/ui/Card";
import { Button } from "~/components/ui/Button";
import { Switch } from "~/components/ui/fields";
import { API_MODE } from "~/lib/api/mode";
import { formatDateTime, formatPaise } from "~/lib/format";
import { useAppState, useCurrentUser } from "~/lib/hooks";
import { GRACE_DAYS, membershipOf } from "~/lib/selectors";
import { cancelRenewal, resumeRenewal, settleSubscriptions, simulateExpiry, simulateRenewal } from "~/lib/services/membership";
import { toast } from "~/lib/toast";
import { SectionHeading } from "~/components/ui/Section";

function Membership() {
  const params = useSearchParams();
  const { user } = useCurrentUser();
  const plans = useAppState((s) => s.plans);
  const subs = useAppState((s) => s.subscriptions);
  const orders = useAppState((s) => s.orders);
  const [annual, setAnnual] = useState(params.get("billing") === "annual");
  const highlight = params.get("plan");

  useEffect(() => { settleSubscriptions(); }, []);

  const sub = subs.find((s) => s.userId === user?.id && s.status !== "expired") ?? subs.find((s) => s.userId === user?.id);
  const live = membershipOf(subs, user?.id);
  const plan = plans.find((p) => p.id === sub?.planId);
  const expired = sub?.status === "expired";
  const mine = orders.filter((o) => o.userId === user?.id && o.items.some((i) => i.type === "membership"));
  const renewal = mine.find((o) => o.status === "pending");

  return (
    <>
      <PageTitle>Membership</PageTitle>
      <PageHeader title="Membership" description="All recorded courses, plus live sessions and mentoring discounts on higher plans." />

      {sub && plan && (
        <section aria-labelledby="current" className="mb-8 rounded-xl border border-accent-200 bg-accent-50 p-5">
          <div className="flex flex-wrap items-center gap-2">
            <SectionHeading id="current" icon="tag" tone="teal" title={<>Your plan: {plan.name}</>} />
            <Badge tone={expired ? "neutral" : sub.status === "past_due" ? "danger" : sub.cancelAtPeriodEnd ? "warning" : "success"}>
              {expired ? "Expired" : sub.status === "past_due" ? "Payment failed" : sub.cancelAtPeriodEnd ? "Ends soon" : "Active"}
            </Badge>
          </div>
          <p className="mt-2" role="status">
            {expired && <>Your membership ended on {formatDateTime(sub.currentPeriodEnd, "date")}. Membership courses are locked, and your progress is saved. Renew to pick up where you left off.</>}
            {!expired && sub.status === "past_due" && <>We could not charge your payment method. Access continues for {GRACE_DAYS} days while we retry. Update your payment method to keep it.</>}
            {!expired && sub.status === "active" && !sub.cancelAtPeriodEnd && <>Renews on {formatDateTime(sub.currentPeriodEnd, "date")} ({sub.billing === "annual" ? "yearly" : "monthly"}, {formatPaise(sub.billing === "annual" ? plan.annualPaise : plan.monthlyPaise)}).</>}
            {!expired && sub.status === "active" && sub.cancelAtPeriodEnd && <>Auto-renewal is off. You keep access until {formatDateTime(sub.currentPeriodEnd, "date")}.</>}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            {live && !sub.cancelAtPeriodEnd && <Button variant="secondary" onClick={async () => { await cancelRenewal(); toast.success("Auto-renewal turned off"); }}>Cancel auto-renewal</Button>}
            {live && sub.cancelAtPeriodEnd && <Button onClick={async () => { await resumeRenewal(); toast.success("Auto-renewal is back on"); }}>Turn auto-renewal back on</Button>}
            {expired && <Button href={`/checkout?plan=${plan.code}&billing=${sub.billing}`}>Renew {plan.name}</Button>}
            {sub.status === "past_due" && renewal && <Button href={`/checkout/${renewal.orderNo}/status`}>Pay the renewal ({formatPaise(renewal.totalPaise)})</Button>}
          </div>
          {!API_MODE && <details className="mt-4 rounded-md border border-dashed border-neutral-300 bg-white p-3 text-sm">
            <summary className="cursor-pointer font-medium">Prototype: simulate billing events</summary>
            <div className="mt-2 flex flex-wrap gap-2">
              <Button size="sm" variant="secondary" onClick={() => simulateRenewal(true)}>Renewal succeeds</Button>
              <Button size="sm" variant="secondary" onClick={() => simulateRenewal(false)}>Renewal payment fails</Button>
              <Button size="sm" variant="secondary" onClick={() => simulateExpiry()}>Jump to expiry</Button>
            </div>
          </details>}
          {mine.length > 0 && <p className="mt-3 text-sm">Invoices: {mine.map((o) => <Link key={o.id} className="mr-3 underline" href={`/orders/${o.orderNo}`}>{o.orderNo}</Link>)}</p>}
        </section>
      )}

      <section aria-labelledby="plans">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3"><SectionHeading id="plans" icon="tag" tone="marigold" title={<>{live ? "Change plan" : "Choose a plan"}</>} /><Switch label="Pay yearly (save about 2 months)" checked={annual} onChange={setAnnual} /></div>
        <ul className="grid gap-4 md:grid-cols-3">
          {plans.map((p) => {
            const current = live?.planId === p.id;
            return (
              <li key={p.id} className={`flex flex-col rounded-xl border bg-white p-5 ${p.code === highlight || p.highlight ? "border-accent shadow-md" : "border-neutral-200"}`}>
                <div className="flex items-center gap-2"><h3 className="text-lg font-semibold">{p.name}</h3>{current && <Badge tone="success">Current</Badge>}</div>
                <p className="text-sm text-muted">{p.tagline}</p>
                <p className="mt-4 text-3xl font-semibold">{formatPaise(annual ? p.annualPaise : p.monthlyPaise)}<span className="text-base font-normal text-muted"> / {annual ? "year" : "month"}</span></p>
                <p className="text-xs text-muted">Includes GST</p>
                <ul className="mt-4 grid flex-1 gap-2 text-sm">{p.features.map((f) => <li key={f} className="flex gap-2"><Icon name="check" className="mt-0.5 size-4 shrink-0 text-success" />{f}</li>)}</ul>
                {current && !sub?.cancelAtPeriodEnd
                  ? <Button className="mt-5" fullWidth variant="secondary" disabled>Your current plan</Button>
                  : <Button className="mt-5" fullWidth variant={p.highlight ? "primary" : "secondary"} href={`/checkout?plan=${p.code}&billing=${annual ? "annual" : "monthly"}`}>{current ? "Keep my plan" : `Choose ${p.name}`}</Button>}
              </li>
            );
          })}
        </ul>
        <p className="mt-4 text-sm text-muted">Cancel auto-renewal at any time; access continues to the end of the period you paid for. See the <Link className="underline" href="/legal/refund">refund policy</Link>.</p>
      </section>
    </>
  );
}

export default function MembershipPage() {
  return <Suspense fallback={null}><Membership /></Suspense>;
}
