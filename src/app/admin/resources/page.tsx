"use client";

import { useState } from "react";

import { AdminPage, useAction } from "~/components/admin/AdminPage";
import { type Col, DataTable } from "~/components/admin/DataTable";
import { Badge } from "~/components/ui/Card";
import { Button } from "~/components/ui/Button";
import { Modal } from "~/components/ui/Modal";
import { Input, Select, Textarea } from "~/components/ui/fields";
import { DISCIPLINES } from "~/data/taxonomy";
import { API_MODE } from "~/lib/api/mode";
import { useAppState } from "~/lib/hooks";
import { deleteResource, saveResource } from "~/lib/services/admin";
import type { ResourceItem, ResourceKind } from "~/lib/types";
import { DialogActions, FormSection } from "~/components/ui/FormParts";

const KINDS: ResourceKind[] = ["template", "checklist", "guide", "dataset", "syntax"];

function ResourceForm({ r, onDone }: { r?: ResourceItem; onDone: () => void }) {
  const app = useAppState((s) => s);
  const run = useAction();
  const [v, setV] = useState({ title: r?.title ?? "", description: r?.description ?? "", kind: r?.kind ?? "template", stageId: String(r?.stageId ?? 1), discipline: r?.discipline ?? "Any", access: r?.access ?? "registered", courseId: r?.courseId ?? "", sizeKb: String(r?.sizeKb ?? 100), format: r?.format ?? "PDF" });
  const [error, setError] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const set = <K extends keyof typeof v>(k: K, x: (typeof v)[K]) => setV((s) => ({ ...s, [k]: x }));
  return (
    <form noValidate className="grid gap-4" onSubmit={async (e) => { e.preventDefault(); if (await run(() => saveResource({ id: r?.id, title: v.title, description: v.description, kind: v.kind as ResourceKind, stageId: Number(v.stageId), discipline: v.discipline, access: v.access as ResourceItem["access"], courseId: v.courseId || undefined, sizeKb: Number(v.sizeKb), format: v.format }, file ?? undefined), "Resource saved", setError)) onDone(); }}>
      {error && <p role="alert" className="rounded-xl bg-danger-50 p-3 text-sm text-danger-800">{error}</p>}
      <FormSection icon="file" tone="teal" title="The resource">
      <Input label="Title" value={v.title} onChange={(e) => set("title", e.target.value)} />
      <Textarea label="Description" rows={2} value={v.description} onChange={(e) => set("description", e.target.value)} />
      </FormSection>
      <FormSection icon="map" tone="marigold" title="Where it fits and who can download">
      <div className="grid gap-4 sm:grid-cols-2">
        <Select label="Type" value={v.kind} onChange={(e) => set("kind", e.target.value as ResourceKind)} options={KINDS.map((k) => ({ value: k, label: k }))} />
        <Select label="PhD stage" value={v.stageId} onChange={(e) => set("stageId", e.target.value)} options={app.stages.map((s) => ({ value: String(s.id), label: s.title }))} />
        <Select label="Discipline" value={v.discipline} onChange={(e) => set("discipline", e.target.value)} options={["Any", ...DISCIPLINES].map((d) => ({ value: d, label: d }))} />
        <Select label="Who can download" value={v.access} onChange={(e) => set("access", e.target.value as ResourceItem["access"])} options={[{ value: "free", label: "Everyone" }, { value: "registered", label: "Logged-in learners" }, { value: "member", label: "Members" }, { value: "course", label: "Learners of a course" }]} />
        {!API_MODE && <><Input label="Format" value={v.format} onChange={(e) => set("format", e.target.value)} /><Input label="Size (KB)" inputMode="numeric" value={v.sizeKb} onChange={(e) => set("sizeKb", e.target.value)} /></>}
      </div>
      {v.access === "course" && <Select label="Course" value={v.courseId} onChange={(e) => set("courseId", e.target.value)} placeholder="Choose" options={app.courses.filter((c) => c.status === "published").map((c) => ({ value: c.id, label: c.title }))} />}
      </FormSection>
      <FormSection icon="download" tone="rose" title="File">
      {API_MODE
        ? <label className="block text-sm font-medium">{r ? "Replace the file (optional)" : "File"}<input type="file" className="mt-1 block min-h-tap text-sm" accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.csv,.sav,.spv,.txt,.zip" onChange={(e) => setFile(e.target.files?.[0] ?? null)} /><span className="mt-1 block text-xs font-normal text-muted">Up to 4 MB. Its size and format are read from the file.</span></label>
        : <p className="text-xs text-muted">The prototype keeps no file. The real upload arrives with the backend.</p>}
      </FormSection>
      <DialogActions><Button type="submit">Save resource</Button></DialogActions>
    </form>
  );
}

export default function AdminResourcesPage() {
  const resources = useAppState((s) => s.resources);
  const run = useAction();
  const [edit, setEdit] = useState<ResourceItem | "new" | null>(null);
  const columns: Col<ResourceItem>[] = [
    { key: "t", header: "Title", render: (r) => r.title, value: (r) => r.title },
    { key: "k", header: "Type", render: (r) => r.kind, value: (r) => r.kind },
    { key: "a", header: "Access", render: (r) => <Badge tone={r.access === "free" ? "success" : "warning"}>{r.access}</Badge>, value: (r) => r.access },
    { key: "f", header: "File", render: (r) => `${r.format}, ${r.sizeKb} KB`, value: (r) => r.format },
    { key: "d", header: "Downloads", align: "right", render: (r) => r.downloads.toLocaleString("en-IN"), value: (r) => r.downloads },
    { key: "x", header: "", render: (r) => <span className="flex gap-1"><Button size="sm" variant="secondary" onClick={() => setEdit(r)}>Edit<span className="sr-only"> {r.title}</span></Button><Button size="sm" variant="ghost" onClick={() => run(() => deleteResource(r.id), "Resource deleted")}>Delete<span className="sr-only"> {r.title}</span></Button></span> },
  ];
  return (
    <AdminPage title="Resource library" description="Templates, checklists and datasets, with who can download each." permission={["content.manage"]} actions={<Button onClick={() => setEdit("new")}>New resource</Button>}>
      <DataTable rows={resources} columns={columns} rowKey={(r) => r.id} caption="Resources" csvName="resources" searchText={(r) => `${r.title} ${r.kind}`} />
      <Modal size="lg" open={!!edit} onClose={() => setEdit(null)} title={edit === "new" ? "New resource" : "Edit resource"}>{edit && <ResourceForm key={edit === "new" ? "new" : edit.id} r={edit === "new" ? undefined : edit} onDone={() => setEdit(null)} />}</Modal>
    </AdminPage>
  );
}
