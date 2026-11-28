"use client";

import Link from "next/link";
import { useState } from "react";

import { AdminPage, useAction } from "~/components/admin/AdminPage";
import { type Col, DataTable } from "~/components/admin/DataTable";
import { COURSE_STATUS } from "~/components/studio/status";
import { Badge } from "~/components/ui/Card";
import { Button } from "~/components/ui/Button";
import { Modal } from "~/components/ui/Modal";
import { Checkbox, Input, Textarea } from "~/components/ui/fields";
import { Tabs } from "~/components/ui/Tabs";
import { formatPaise } from "~/lib/format";
import { useAppState } from "~/lib/hooks";
import { allLessons } from "~/lib/selectors";
import { deleteCategory, saveCategory, saveStage } from "~/lib/services/admin";
import { setCourseStatus, updateCourse } from "~/lib/services/studio";
import { courseReadiness } from "~/lib/studio";
import type { Course } from "~/lib/types";

function PricingForm({ course, onDone }: { course: Course; onDone: () => void }) {
  const run = useAction();
  const [price, setPrice] = useState(String(course.pricePaise / 100));
  const [compare, setCompare] = useState(course.compareAtPaise ? String(course.compareAtPaise / 100) : "");
  const [lifetime, setLifetime] = useState(course.accessDays === null);
  const [days, setDays] = useState(String(course.accessDays ?? 365));
  const [error, setError] = useState("");
  return (
    <form noValidate className="grid gap-3" onSubmit={async (e) => {
      e.preventDefault();
      if (await run(() => updateCourse(course.id, { pricePaise: Math.round(Number(price) * 100), compareAtPaise: compare ? Math.round(Number(compare) * 100) : undefined, saleEndsAt: compare ? course.saleEndsAt : undefined, accessDays: lifetime ? null : Number(days) }), "Pricing saved", setError)) onDone();
    }}>
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      <Input label="Price (₹, including GST)" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} />
      <Input label="Original price (₹) for a sale" inputMode="decimal" value={compare} onChange={(e) => setCompare(e.target.value)} />
      <Checkbox label="Lifetime access" checked={lifetime} onChange={(e) => setLifetime(e.target.checked)} />
      {!lifetime && <Input label="Access (days)" inputMode="numeric" value={days} onChange={(e) => setDays(e.target.value)} />}
      <Button type="submit" className="self-start">Save</Button>
    </form>
  );
}

export default function AdminCoursesPage() {
  const app = useAppState((s) => s);
  const run = useAction();
  const [price, setPrice] = useState<Course | null>(null);
  const [back, setBack] = useState<Course | null>(null);
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [cat, setCat] = useState("");
  const [renaming, setRenaming] = useState<Record<string, string>>({});
  const [stageEdit, setStageEdit] = useState<Record<number, { title: string; summary: string }>>({});
  const queue = app.courses.filter((c) => c.status === "in_review");
  const names = (c: Course) => c.instructorIds.map((id) => app.users.find((u) => u.id === id)?.fullName).join(", ");

  const columns: Col<Course>[] = [
    { key: "t", header: "Course", render: (c) => <Link className="font-medium underline" href={`/studio/courses/${c.id}`}>{c.title}</Link>, value: (c) => c.title },
    { key: "i", header: "Instructors", render: names, value: names },
    { key: "s", header: "Status", render: (c) => <Badge tone={COURSE_STATUS[c.status].tone}>{COURSE_STATUS[c.status].label}</Badge>, value: (c) => c.status },
    { key: "p", header: "Price", align: "right", render: (c) => (c.pricePaise ? formatPaise(c.pricePaise) : "Free"), value: (c) => c.pricePaise / 100 },
    { key: "a", header: "Access", render: (c) => (c.accessDays ? `${c.accessDays} days` : "Lifetime"), value: (c) => c.accessDays ?? 99999 },
    { key: "l", header: "Learners", align: "right", render: (c) => app.enrolments.filter((e) => e.courseId === c.id && e.status === "active").length, value: (c) => app.enrolments.filter((e) => e.courseId === c.id && e.status === "active").length },
    { key: "x", header: "", render: (c) => <span className="flex flex-wrap gap-1"><Button size="sm" variant="secondary" onClick={() => setPrice(c)}>Pricing<span className="sr-only"> for {c.title}</span></Button>{c.status === "published" && <Button size="sm" variant="ghost" onClick={() => run(() => setCourseStatus(c.id, "unpublish"), "Course unpublished")}>Unpublish</Button>}</span> },
  ];

  return (
    <AdminPage title="Courses" description="Approve courses, set prices and access, and organise categories and stages." permission={["course.manage"]}>
      <Tabs label="Courses" tabs={[
        { id: "queue", label: `Approval queue (${queue.length})`, content: queue.length === 0 ? <p className="text-muted">Nothing is waiting for review.</p> : (
          <ul className="grid gap-3">{queue.map((c) => { const r = courseReadiness(app, c); return (
            <li key={c.id} className="rounded-lg border border-neutral-200 bg-white p-4"><h3 className="font-display text-lg font-semibold">{c.title}</h3><p className="text-sm text-muted">{names(c)} · {allLessons(c).length} lessons · {c.pricePaise ? formatPaise(c.pricePaise) : "Free"}</p>
              {!r.ok && <ul className="mt-1 list-disc pl-5 text-sm text-danger">{r.problems.map((p) => <li key={p}>{p}</li>)}</ul>}
              <div className="mt-3 flex flex-wrap gap-2"><Button size="sm" variant="secondary" onClick={() => window.open(`/courses/${c.slug}?preview=1`, "_blank", "noopener")}>Preview</Button><Button size="sm" onClick={() => run(() => setCourseStatus(c.id, "approve"), "Course published")}>Approve and publish<span className="sr-only">: {c.title}</span></Button><Button size="sm" variant="secondary" onClick={() => { setBack(c); setNote(""); setError(""); }}>Send back<span className="sr-only">: {c.title}</span></Button></div></li>); })}</ul>) },
        { id: "all", label: "All courses", content: <DataTable rows={app.courses} columns={columns} rowKey={(c) => c.id} caption="Courses" csvName="courses" searchText={(c) => `${c.title} ${names(c)}`} /> },
        { id: "cats", label: "Categories", content: (
          <div className="max-w-xl"><ul className="grid gap-2">{app.categories.map((c) => (
            <li key={c.id} className="flex flex-wrap items-end gap-2 rounded-md border border-neutral-200 bg-white p-2">
              <div className="min-w-40 flex-1"><Input label={`Name of ${c.name}`} hideLabel value={renaming[c.id] ?? c.name} onChange={(e) => setRenaming({ ...renaming, [c.id]: e.target.value })} /></div>
              <span className="text-sm text-muted">{app.courses.filter((x) => x.categoryId === c.id).length} courses</span>
              <Button size="sm" variant="secondary" disabled={renaming[c.id] === undefined || renaming[c.id] === c.name} onClick={() => run(() => saveCategory({ ...c, name: renaming[c.id] }), "Category renamed")}>Rename</Button>
              <Button size="sm" variant="ghost" onClick={() => run(() => deleteCategory(c.id), "Category deleted")}>Delete<span className="sr-only"> {c.name}</span></Button></li>))}</ul>
            <form className="mt-3 flex items-end gap-2" onSubmit={async (e) => { e.preventDefault(); if (await run(() => saveCategory({ id: "", slug: "", name: cat }), "Category added")) setCat(""); }}><Input label="New category" value={cat} onChange={(e) => setCat(e.target.value)} /><Button type="submit">Add</Button></form></div>) },
        { id: "stages", label: "PhD stages", content: (
          <ul className="grid max-w-3xl gap-3">{app.stages.map((s) => { const e = stageEdit[s.id] ?? { title: s.title, summary: s.summary }; return (
            <li key={s.id} className="grid gap-2 rounded-md border border-neutral-200 bg-white p-3"><Input label={`Stage ${s.id} title`} value={e.title} onChange={(ev) => setStageEdit({ ...stageEdit, [s.id]: { ...e, title: ev.target.value } })} /><Textarea label="Summary" rows={2} value={e.summary} onChange={(ev) => setStageEdit({ ...stageEdit, [s.id]: { ...e, summary: ev.target.value } })} />
              <Button size="sm" variant="secondary" className="self-start" disabled={!stageEdit[s.id]} onClick={() => run(() => saveStage({ ...s, ...e }), "Stage saved")}>Save stage {s.id}</Button></li>); })}</ul>) },
      ]} />
      <Modal open={!!price} onClose={() => setPrice(null)} title={`Pricing: ${price?.title ?? ""}`}>{price && <PricingForm key={price.id} course={price} onDone={() => setPrice(null)} />}</Modal>
      <Modal open={!!back} onClose={() => setBack(null)} title={`Send back: ${back?.title ?? ""}`}>
        {back && <div className="grid gap-3">{error && <p role="alert" className="text-sm text-danger">{error}</p>}<Textarea label="What needs to change?" rows={4} value={note} onChange={(e) => setNote(e.target.value)} /><Button className="self-start" onClick={async () => { if (await run(() => setCourseStatus(back.id, "reject", note), "Sent back to the instructor", setError)) setBack(null); }}>Send back</Button></div>}
      </Modal>
    </AdminPage>
  );
}
