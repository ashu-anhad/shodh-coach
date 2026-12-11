"use client";

import { Suspense, useState } from "react";

import { AdminPage, useAction } from "~/components/admin/AdminPage";
import { CoursesScreen, NewCourseButton } from "~/components/studio/CoursesScreen";
import { Button } from "~/components/ui/Button";
import { Input, Textarea } from "~/components/ui/fields";
import { Tabs } from "~/components/ui/Tabs";
import { useAppState } from "~/lib/hooks";
import { deleteCategory, saveCategory, saveStage } from "~/lib/services/admin";

export default function AdminCoursesPage() {
  const app = useAppState((s) => s);
  const run = useAction();
  const [cat, setCat] = useState("");
  const [renaming, setRenaming] = useState<Record<string, string>>({});
  const [stageEdit, setStageEdit] = useState<Record<number, { title: string; summary: string }>>({});

  return (
    <AdminPage title="Courses" description="Create, edit and publish courses, and organise categories and PhD stages." permission={["course.manage"]} actions={<NewCourseButton />}>
      <Tabs label="Courses" tabs={[
        { id: "courses", label: "Courses", content: <Suspense fallback={null}><CoursesScreen /></Suspense> },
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
    </AdminPage>
  );
}
