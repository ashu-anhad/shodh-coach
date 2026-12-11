"use client";

import { useState } from "react";

import { AdminPage, useAction } from "~/components/admin/AdminPage";
import { type Col, DataTable } from "~/components/admin/DataTable";
import { Badge } from "~/components/ui/Card";
import { Button } from "~/components/ui/Button";
import { Modal } from "~/components/ui/Modal";
import { Checkbox, Input, Select, Textarea } from "~/components/ui/fields";
import { Tabs } from "~/components/ui/Tabs";
import { formatDateTime, formatPaise } from "~/lib/format";
import { useAppState } from "~/lib/hooks";
import { adminCancelSubscription, adminGrantMembership, savePlan } from "~/lib/services/admin";
import type { MembershipPlan, Subscription } from "~/lib/types";
import { ChoicePills, DialogActions, FormSection } from "~/components/ui/FormParts";

function PlanForm({ plan, onDone }: { plan: MembershipPlan; onDone: () => void }) {
  const run = useAction();
  const [v, setV] = useState({ name: plan.name, tagline: plan.tagline, monthly: String(plan.monthlyPaise / 100), annual: String(plan.annualPaise / 100), discount: String(plan.discountPct), features: plan.features.join("\n"), live: plan.liveAccess, highlight: !!plan.highlight });
  const [error, setError] = useState("");
  return (
    <form noValidate className="grid gap-4" onSubmit={async (e) => {
      e.preventDefault();
      if (await run(() => savePlan({ ...plan, name: v.name, tagline: v.tagline, monthlyPaise: Math.round(Number(v.monthly) * 100), annualPaise: Math.round(Number(v.annual) * 100), discountPct: Number(v.discount), features: v.features.split("\n").map((x) => x.trim()).filter(Boolean), liveAccess: v.live, highlight: v.highlight }), "Plan saved", setError)) onDone();
    }}>
      {error && <p role="alert" className="rounded-xl bg-danger-50 p-3 text-sm text-danger-800">{error}</p>}
      <FormSection icon="star" tone="teal" title="The plan">
      <Input label="Name" value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} />
      <Input label="Tagline" value={v.tagline} onChange={(e) => setV({ ...v, tagline: e.target.value })} />
      </FormSection>
      <FormSection icon="tag" tone="marigold" title="Prices" hint="Including GST">
      <div className="grid gap-3 sm:grid-cols-3"><Input label="Monthly (₹)" inputMode="decimal" value={v.monthly} onChange={(e) => setV({ ...v, monthly: e.target.value })} /><Input label="Yearly (₹)" inputMode="decimal" value={v.annual} onChange={(e) => setV({ ...v, annual: e.target.value })} /><Input label="Discount on mentoring (%)" inputMode="numeric" value={v.discount} onChange={(e) => setV({ ...v, discount: e.target.value })} /></div>
      </FormSection>
      <FormSection icon="check" tone="rose" title="What members get">
      <Textarea label="Features" hint="One per line." rows={5} value={v.features} onChange={(e) => setV({ ...v, features: e.target.value })} />
      <Checkbox label="Includes live sessions" checked={v.live} onChange={(e) => setV({ ...v, live: e.target.checked })} />
      <Checkbox label="Show as the most popular plan" checked={v.highlight} onChange={(e) => setV({ ...v, highlight: e.target.checked })} />
      </FormSection>
      <DialogActions><Button type="submit">Save plan</Button></DialogActions>
    </form>
  );
}

export default function AdminMembershipsPage() {
  const app = useAppState((s) => s);
  const run = useAction();
  const [edit, setEdit] = useState<MembershipPlan | null>(null);
  const [grant, setGrant] = useState(false);
  const [email, setEmail] = useState("");
  const [planId, setPlanId] = useState("");
  const [billing, setBilling] = useState<"monthly" | "annual">("monthly");
  const [error, setError] = useState("");
  const name = (id: string) => app.users.find((u) => u.id === id)?.fullName ?? id;
  const plan = (id: string) => app.plans.find((p) => p.id === id)?.name ?? id;
  const subCols: Col<Subscription>[] = [
    { key: "u", header: "Subscriber", render: (s) => name(s.userId), value: (s) => name(s.userId) },
    { key: "p", header: "Plan", render: (s) => `${plan(s.planId)} (${s.billing})`, value: (s) => plan(s.planId) },
    { key: "s", header: "Status", render: (s) => <Badge tone={s.status === "active" ? "success" : s.status === "past_due" ? "danger" : "neutral"}>{s.status}{s.cancelAtPeriodEnd && s.status !== "expired" ? ", ends at period end" : ""}</Badge>, value: (s) => s.status },
    { key: "e", header: "Period ends", render: (s) => formatDateTime(s.currentPeriodEnd, "date"), value: (s) => s.currentPeriodEnd },
    { key: "a", header: "", render: (s) => s.status !== "expired" ? <span className="flex gap-1"><Button size="sm" variant="secondary" onClick={() => run(() => adminCancelSubscription(s.id, false), "Will end at the period end")}>End at period end</Button><Button size="sm" variant="ghost" onClick={() => run(() => adminCancelSubscription(s.id, true), "Membership ended")}>End now</Button></span> : null },
  ];
  return (
    <AdminPage title="Memberships" description="Plans, prices and subscribers." permission={["order.manage"]} actions={<Button onClick={() => setGrant(true)}>Grant a membership</Button>}>
      <Tabs label="Memberships" tabs={[
        { id: "plans", label: "Plans", content: (
          <ul className="grid gap-3 md:grid-cols-3">{app.plans.map((p) => (
            <li key={p.id} className="rounded-lg border border-neutral-200 bg-white p-4"><div className="flex items-center gap-2"><h2 className="text-lg font-semibold">{p.name}</h2>{p.highlight && <Badge tone="accent">Popular</Badge>}</div>
              <p className="text-sm text-muted">{p.tagline}</p><p className="mt-2">{formatPaise(p.monthlyPaise)} / month · {formatPaise(p.annualPaise)} / year</p>
              <p className="text-sm text-muted">{app.subscriptions.filter((s) => s.planId === p.id && s.status !== "expired").length} active subscribers</p>
              <Button size="sm" variant="secondary" className="mt-2" onClick={() => setEdit(p)}>Edit<span className="sr-only"> {p.name}</span></Button></li>
          ))}</ul>) },
        { id: "subs", label: `Subscribers (${app.subscriptions.length})`, content: <DataTable rows={app.subscriptions} columns={subCols} rowKey={(s) => s.id} caption="Subscribers" csvName="subscribers" searchText={(s) => name(s.userId)} /> },
      ]} />
      <Modal size="lg" open={!!edit} onClose={() => setEdit(null)} title={`Edit ${edit?.name ?? ""}`}>{edit && <PlanForm key={edit.id} plan={edit} onDone={() => setEdit(null)} />}</Modal>
      <Modal size="lg" open={grant} onClose={() => setGrant(false)} title="Grant a membership" description="For a gift, a partnership or a fix. No payment is taken.">
        <form noValidate className="grid gap-3" onSubmit={async (e) => { e.preventDefault(); setError(""); if (await run(() => adminGrantMembership(email, planId, billing), "Membership granted", setError)) setGrant(false); }}>
          {error && <p role="alert" className="rounded-xl bg-danger-50 p-3 text-sm text-danger-800">{error}</p>}
          <Input label="Learner's email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          <Select label="Plan" value={planId} onChange={(e) => setPlanId(e.target.value)} placeholder="Choose" options={app.plans.map((p) => ({ value: p.id, label: p.name }))} />
          <ChoicePills legend="Length" name="grant-length" value={billing} onChange={setBilling} options={[{ value: "monthly", label: "One month" }, { value: "annual", label: "One year" }]} />
          <DialogActions><Button type="submit">Grant membership</Button></DialogActions>
        </form>
      </Modal>
    </AdminPage>
  );
}
