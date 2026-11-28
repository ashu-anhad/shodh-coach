"use client";

import { useState } from "react";

import { AdminPage, useAction } from "~/components/admin/AdminPage";
import { type Col, DataTable } from "~/components/admin/DataTable";
import { Badge } from "~/components/ui/Card";
import { Button } from "~/components/ui/Button";
import { Modal } from "~/components/ui/Modal";
import { Checkbox, Input, Select, Textarea } from "~/components/ui/fields";
import { formatPaise } from "~/lib/format";
import { useAppState } from "~/lib/hooks";
import { bundleValue } from "~/lib/selectors";
import { saveBundle } from "~/lib/services/admin";
import type { Bundle } from "~/lib/types";

function BundleForm({ bundle, onDone }: { bundle?: Bundle; onDone: () => void }) {
  const app = useAppState((s) => s);
  const run = useAction();
  const [v, setV] = useState({ title: bundle?.title ?? "", subtitle: bundle?.subtitle ?? "", description: bundle?.description ?? "", type: (bundle?.type ?? "journey") as Bundle["type"], courseIds: bundle?.courseIds ?? [], extras: bundle?.extras.join("\n") ?? "", price: bundle ? String(bundle.pricePaise / 100) : "", path: bundle?.isLearningPath ?? false, status: (bundle?.status ?? "draft") as Bundle["status"], hue: bundle?.hue ?? 200 });
  const [error, setError] = useState("");
  const value = bundleValue(app.courses, v.courseIds);
  const set = <K extends keyof typeof v>(k: K, x: (typeof v)[K]) => setV((s) => ({ ...s, [k]: x }));
  return (
    <form noValidate className="grid gap-3" onSubmit={async (e) => {
      e.preventDefault();
      if (await run(() => saveBundle({ id: bundle?.id ?? "", slug: bundle?.slug ?? "", title: v.title, subtitle: v.subtitle, description: v.description, type: v.type, stageId: bundle?.stageId, courseIds: v.courseIds, extras: v.extras.split("\n").map((x) => x.trim()).filter(Boolean), pricePaise: Math.round(Number(v.price) * 100), isLearningPath: v.path, status: v.status, hue: v.hue }), "Bundle saved", setError)) onDone();
    }}>
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      <Input label="Title" value={v.title} onChange={(e) => set("title", e.target.value)} />
      <Input label="Subtitle" value={v.subtitle} onChange={(e) => set("subtitle", e.target.value)} />
      <Textarea label="Description" rows={3} value={v.description} onChange={(e) => set("description", e.target.value)} />
      <fieldset><legend className="mb-1 font-medium">Courses (ticked order is the order learners see for a learning path)</legend>
        <div className="grid max-h-48 gap-1 overflow-y-auto sm:grid-cols-2">{app.courses.filter((c) => c.status === "published").map((c) => <Checkbox key={c.id} label={c.title} checked={v.courseIds.includes(c.id)} onChange={(e) => set("courseIds", e.target.checked ? [...v.courseIds, c.id] : v.courseIds.filter((x) => x !== c.id))} />)}</div></fieldset>
      <Textarea label="Extras" hint="One per line, such as “2 data clinics”." rows={2} value={v.extras} onChange={(e) => set("extras", e.target.value)} />
      <div className="grid gap-3 sm:grid-cols-3">
        <Input label="Bundle price (₹)" inputMode="decimal" hint={`Courses cost ${formatPaise(value)} separately`} value={v.price} onChange={(e) => set("price", e.target.value)} />
        <Select label="Type" value={v.type} onChange={(e) => set("type", e.target.value as Bundle["type"])} options={[{ value: "stage", label: "By stage" }, { value: "tool", label: "By tool" }, { value: "journey", label: "Whole journey" }]} />
        <Select label="Status" value={v.status} onChange={(e) => set("status", e.target.value as Bundle["status"])} options={[{ value: "draft", label: "Draft" }, { value: "published", label: "Published" }, { value: "archived", label: "Archived" }]} />
      </div>
      <Checkbox label="This is a learning path (earns a path certificate)" checked={v.path} onChange={(e) => set("path", e.target.checked)} />
      <Button type="submit" className="self-start">Save bundle</Button>
    </form>
  );
}

export default function AdminBundlesPage() {
  const app = useAppState((s) => s);
  const [edit, setEdit] = useState<Bundle | "new" | null>(null);
  const columns: Col<Bundle>[] = [
    { key: "t", header: "Bundle", render: (b) => b.title, value: (b) => b.title },
    { key: "c", header: "Courses", align: "right", render: (b) => b.courseIds.length, value: (b) => b.courseIds.length },
    { key: "p", header: "Price", align: "right", render: (b) => <span>{formatPaise(b.pricePaise)}<span className="block text-xs text-muted">worth {formatPaise(bundleValue(app.courses, b.courseIds))}</span></span>, value: (b) => b.pricePaise / 100 },
    { key: "k", header: "Kind", render: (b) => (b.isLearningPath ? "Learning path" : "Bundle"), value: (b) => (b.isLearningPath ? "path" : "bundle") },
    { key: "s", header: "Status", render: (b) => <Badge tone={b.status === "published" ? "success" : "neutral"}>{b.status}</Badge>, value: (b) => b.status },
    { key: "e", header: "", render: (b) => <Button size="sm" variant="secondary" onClick={() => setEdit(b)}>Edit<span className="sr-only"> {b.title}</span></Button> },
  ];
  return (
    <AdminPage title="Bundles" description="Courses sold together at a lower price, and learning paths." permission={["bundle.manage"]} actions={<Button onClick={() => setEdit("new")}>New bundle</Button>}>
      <DataTable rows={app.bundles} columns={columns} rowKey={(b) => b.id} caption="Bundles" csvName="bundles" searchText={(b) => b.title} />
      <Modal open={!!edit} onClose={() => setEdit(null)} title={edit === "new" ? "New bundle" : "Edit bundle"} className="max-w-2xl">{edit && <BundleForm key={edit === "new" ? "new" : edit.id} bundle={edit === "new" ? undefined : edit} onDone={() => setEdit(null)} />}</Modal>
    </AdminPage>
  );
}
