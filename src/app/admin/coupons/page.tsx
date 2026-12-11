"use client";

import { useState } from "react";

import { AdminPage, useAction } from "~/components/admin/AdminPage";
import { type Col, DataTable } from "~/components/admin/DataTable";
import { Badge } from "~/components/ui/Card";
import { Button } from "~/components/ui/Button";
import { Modal } from "~/components/ui/Modal";
import { Checkbox, Input } from "~/components/ui/fields";
import { formatDateTime, formatPaise } from "~/lib/format";
import { useAppState } from "~/lib/hooks";
import { saveCoupon } from "~/lib/services/admin";
import type { Coupon } from "~/lib/types";
import { ChoiceCards, DialogActions, FormSection } from "~/components/ui/FormParts";

const toLocal = (iso: string) => new Date(new Date(iso).getTime() + 5.5 * 3600e3).toISOString().slice(0, 16);
const fromLocal = (s: string) => new Date(`${s}:00+05:30`).toISOString();

function CouponForm({ coupon, onDone }: { coupon?: Coupon; onDone: () => void }) {
  const run = useAction();
  const [v, setV] = useState(() => ({
    code: coupon?.code ?? "", type: (coupon?.type ?? "percent") as Coupon["type"], value: coupon ? String(coupon.type === "flat" ? coupon.value / 100 : coupon.value) : "",
    max: coupon?.maxDiscountPaise ? String(coupon.maxDiscountPaise / 100) : "", min: coupon?.minOrderPaise ? String(coupon.minOrderPaise / 100) : "",
    starts: toLocal(coupon?.startsAt ?? new Date().toISOString()), ends: toLocal(coupon?.endsAt ?? new Date(Date.now() + 30 * 86400e3).toISOString()),
    limit: coupon?.usageLimit ? String(coupon.usageLimit) : "", perUser: coupon?.perUserLimit ? String(coupon.perUserLimit) : "", first: coupon?.firstPurchaseOnly ?? false, active: coupon?.active ?? true,
  }));
  const [error, setError] = useState("");
  const set = <K extends keyof typeof v>(k: K, x: (typeof v)[K]) => setV((s) => ({ ...s, [k]: x }));
  const paise = (s: string) => (s ? Math.round(Number(s) * 100) : undefined);
  return (
    <form noValidate className="grid gap-4" onSubmit={async (e) => {
      e.preventDefault();
      setError("");
      if (await run(() => saveCoupon({ id: coupon?.id, code: v.code, type: v.type, value: v.type === "flat" ? Math.round(Number(v.value) * 100) : Number(v.value), maxDiscountPaise: v.type === "percent" ? paise(v.max) : undefined, minOrderPaise: paise(v.min), startsAt: fromLocal(v.starts), endsAt: fromLocal(v.ends), usageLimit: v.limit ? Number(v.limit) : undefined, perUserLimit: v.perUser ? Number(v.perUser) : undefined, firstPurchaseOnly: v.first, active: v.active }), "Coupon saved", setError)) onDone();
    }}>
      {error && <p role="alert" className="rounded-xl bg-danger-50 p-3 text-sm text-danger-800">{error}</p>}
      <FormSection icon="tag" tone="teal" title="Discount" hint="Coupons apply to courses and bundles, not to memberships or tickets">
        <div className="max-w-xs"><Input label="Code" value={v.code} onChange={(e) => set("code", e.target.value)} autoCapitalize="characters" /></div>
        <ChoiceCards legend="Type of discount" name="coupon-type" value={v.type} onChange={(t) => set("type", t)}
          options={[{ value: "percent", label: "Percentage off", hint: "e.g. 20% off", icon: "tag" }, { value: "flat", label: "Flat amount off", hint: "e.g. ₹500 off", icon: "receipt" }]} />
        <div className="grid gap-4 sm:grid-cols-3">
          <Input label={v.type === "percent" ? "Percent (1 to 100)" : "Amount (₹)"} inputMode="decimal" value={v.value} onChange={(e) => set("value", e.target.value)} />
          {v.type === "percent" && <Input label="Largest discount (₹)" hint="Optional" inputMode="decimal" value={v.max} onChange={(e) => set("max", e.target.value)} />}
          <Input label="Smallest order (₹)" hint="Optional" inputMode="decimal" value={v.min} onChange={(e) => set("min", e.target.value)} />
        </div>
      </FormSection>
      <FormSection icon="calendar" tone="marigold" title="When it works" hint="Times are in IST">
        <div className="grid gap-4 sm:grid-cols-2">
          <Input label="Starts" type="datetime-local" value={v.starts} onChange={(e) => set("starts", e.target.value)} />
          <Input label="Ends" type="datetime-local" value={v.ends} onChange={(e) => set("ends", e.target.value)} />
        </div>
      </FormSection>
      <FormSection icon="users" tone="rose" title="Limits">
        <div className="grid gap-4 sm:grid-cols-2">
          <Input label="Total uses" hint="Optional" inputMode="numeric" value={v.limit} onChange={(e) => set("limit", e.target.value)} />
          <Input label="Uses per person" hint="Optional" inputMode="numeric" value={v.perUser} onChange={(e) => set("perUser", e.target.value)} />
        </div>
        <div className="flex flex-wrap gap-x-6">
          <Checkbox label="First purchase only" checked={v.first} onChange={(e) => set("first", e.target.checked)} />
          <Checkbox label="Active" checked={v.active} onChange={(e) => set("active", e.target.checked)} />
        </div>
      </FormSection>
      <DialogActions><Button type="submit">Save coupon</Button></DialogActions>
    </form>
  );
}

export default function AdminCouponsPage() {
  const coupons = useAppState((s) => s.coupons);
  const [edit, setEdit] = useState<Coupon | "new" | null>(null);
  const columns: Col<Coupon>[] = [
    { key: "c", header: "Code", render: (c) => <span className="font-mono font-medium">{c.code}</span>, value: (c) => c.code },
    { key: "d", header: "Discount", render: (c) => (c.type === "percent" ? `${c.value}%${c.maxDiscountPaise ? ` up to ${formatPaise(c.maxDiscountPaise)}` : ""}` : formatPaise(c.value)), value: (c) => `${c.type} ${c.value}` },
    { key: "w", header: "Valid", render: (c) => `${formatDateTime(c.startsAt, "date")} to ${formatDateTime(c.endsAt, "date")}`, value: (c) => c.endsAt },
    { key: "u", header: "Used", align: "right", render: (c) => `${c.used}${c.usageLimit ? ` of ${c.usageLimit}` : ""}`, value: (c) => c.used },
    { key: "s", header: "Status", render: (c) => <Badge tone={c.active && new Date(c.endsAt) > new Date() ? "success" : "neutral"}>{!c.active ? "Off" : new Date(c.endsAt) < new Date() ? "Expired" : "Live"}</Badge>, value: (c) => (c.active ? "on" : "off") },
    { key: "e", header: "", render: (c) => <Button size="sm" variant="secondary" onClick={() => setEdit(c)}>Edit<span className="sr-only"> {c.code}</span></Button> },
  ];
  return (
    <AdminPage title="Coupons" description="Percentage or flat discounts with dates, limits and a first-purchase option." permission={["coupon.manage"]} actions={<Button onClick={() => setEdit("new")}>New coupon</Button>}>
      <DataTable rows={coupons} columns={columns} rowKey={(c) => c.id} caption="Coupons" csvName="coupons" searchText={(c) => c.code} />
      <Modal size="lg" open={!!edit} onClose={() => setEdit(null)} title={edit === "new" ? "New coupon" : "Edit coupon"}>{edit && <CouponForm key={edit === "new" ? "new" : edit.id} coupon={edit === "new" ? undefined : edit} onDone={() => setEdit(null)} />}</Modal>
    </AdminPage>
  );
}
