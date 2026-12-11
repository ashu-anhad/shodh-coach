"use client";

import Link from "next/link";
import { useState } from "react";

import { PageHeader } from "~/components/layout/PageHeader";
import { PageTitle } from "~/components/layout/PageTitle";
import { Icon } from "~/components/layout/Icon";
import { Button } from "~/components/ui/Button";
import { Badge } from "~/components/ui/Card";
import { Switch } from "~/components/ui/fields";
import { formatPaise } from "~/lib/format";
import { useAppState } from "~/lib/hooks";
import { SectionHeading } from "~/components/ui/Section";

export default function PricingPage() {
  const plans = useAppState((s) => s.plans);
  const [annual, setAnnual] = useState(false);
  return (
    <>
      <PageTitle>Pricing</PageTitle>
      <PageHeader title="Pricing" description="Buy a course, save with a bundle, or join as a member. All prices include GST." />

      <section aria-labelledby="ways" className="mb-10">
        <SectionHeading id="ways" icon="map" tone="teal" title="Three ways to learn" className="mb-4" />
        <ul className="grid gap-4 md:grid-cols-3">
          <li className="rounded-lg border border-neutral-200 bg-white p-4"><h3 className="font-semibold">Single courses</h3><p className="mt-1 text-sm text-muted">Pay once for the course you need. Lifetime access unless the course says otherwise.</p><Button className="mt-3" variant="secondary" href="/courses">Browse courses</Button></li>
          <li className="rounded-lg border border-neutral-200 bg-white p-4"><h3 className="font-semibold">Bundles and learning paths</h3><p className="mt-1 text-sm text-muted">Several courses together at a lower price, often with clinics or reviews included.</p><Button className="mt-3" variant="secondary" href="/bundles">See bundles</Button></li>
          <li className="rounded-lg border border-neutral-200 bg-white p-4"><h3 className="font-semibold">Membership</h3><p className="mt-1 text-sm text-muted">Monthly or yearly access to many courses, live sessions and resources.</p><Button className="mt-3" variant="secondary" href="#plans">Compare plans</Button></li>
        </ul>
      </section>

      <section aria-labelledby="plans" id="plans">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <SectionHeading id="plans" icon="tag" tone="marigold" title="Membership plans" />
          <Switch label="Pay yearly (save about 2 months)" checked={annual} onChange={setAnnual} />
        </div>
        <ul className="grid gap-4 md:grid-cols-3">
          {plans.map((p) => (
            <li key={p.id} className={`flex flex-col rounded-xl border bg-white p-5 ${p.highlight ? "border-accent shadow-md" : "border-neutral-200"}`}>
              <div className="flex items-center gap-2"><h3 className="text-lg font-semibold">{p.name}</h3>{p.highlight && <Badge tone="accent">Most popular</Badge>}</div>
              <p className="text-sm text-muted">{p.tagline}</p>
              <p className="mt-4 text-3xl font-semibold">{formatPaise(annual ? p.annualPaise : p.monthlyPaise)}<span className="text-base font-normal text-muted"> / {annual ? "year" : "month"}</span></p>
              {annual && <p className="text-sm text-muted">{formatPaise(Math.round(p.annualPaise / 12))} a month</p>}
              <ul className="mt-4 grid flex-1 gap-2 text-sm">
                {p.features.map((f) => <li key={f} className="flex gap-2"><Icon name="check" className="mt-0.5 size-4 shrink-0 text-success" />{f}</li>)}
              </ul>
              <Button className="mt-5" fullWidth variant={p.highlight ? "primary" : "secondary"} href={`/membership?plan=${p.code}&billing=${annual ? "annual" : "monthly"}`}>Choose {p.name}</Button>
            </li>
          ))}
        </ul>
        <p className="mt-4 text-sm text-muted">Cancel any time. Your plan stays active until the end of the period you paid for. See the <Link className="underline" href="/legal/refund">refund policy</Link>.</p>
      </section>
    </>
  );
}
