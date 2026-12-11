"use client";

import { Suspense, useState } from "react";

import { AdminPage, useAction } from "~/components/admin/AdminPage";
import { CoursesScreen, NewCourseButton } from "~/components/studio/CoursesScreen";
import { Button } from "~/components/ui/Button";
import { Input, Textarea } from "~/components/ui/fields";
import { Tabs } from "~/components/ui/Tabs";
import { useAppState } from "~/lib/hooks";
import { deleteCategory, saveCategory, saveStage } from "~/lib/services/admin";
import { IconTile } from "~/components/ui/Section";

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
          <div className="max-w-3xl"><ul className="grid gap-2">{app.categories.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center gap-2 rounded-xl border border-neutral-200 bg-white p-3">
              <div className="min-w-40 flex-1"><Input label={`Name of ${c.name}`} hideLabel value={renaming[c.id] ?? c.name} onChange={(e) => setRenaming({ ...renaming, [c.id]: e.target.value })} /></div>
              <span className="rounded-full bg-accent-50 px-2.5 py-0.5 text-xs font-semibold text-accent-800">{app.courses.filter((x) => x.categoryId === c.id).length} courses</span>
              <Button size="sm" variant="secondary" disabled={renaming[c.id] === undefined || renaming[c.id] === c.name} onClick={() => run(() => saveCategory({ ...c, name: renaming[c.id] }), "Category renamed")}>Rename</Button>
              <Button size="sm" variant="ghost" onClick={() => run(() => deleteCategory(c.id), "Category deleted")}>Delete<span className="sr-only"> {c.name}</span></Button></li>))}</ul>
            <form className="mt-4 flex flex-wrap items-end gap-3 rounded-2xl border border-accent-100 bg-accent-50 p-4 [&>div]:flex-1" onSubmit={async (e) => { e.preventDefault(); if (await run(() => saveCategory({ id: "", slug: "", name: cat }), "Category added")) setCat(""); }}><Input label="New category" value={cat} onChange={(e) => setCat(e.target.value)} /><Button type="submit">Add</Button></form></div>) },
        { id: "stages", label: "PhD stages", content: (
          <ul className="grid max-w-3xl gap-3">{app.stages.map((s) => { const e = stageEdit[s.id] ?? { title: s.title, summary: s.summary }; return (
            <li key={s.id} className="grid gap-3 rounded-2xl border border-neutral-200 bg-white p-4"><div className="flex items-center gap-3"><IconTile icon="map" tone={(["teal", "marigold", "rose"] as const)[(s.id - 1) % 3]} size="sm" /><span className="font-display text-lg font-bold">Stage {s.id}</span></div><Input label={`Stage ${s.id} title`} value={e.title} onChange={(ev) => setStageEdit({ ...stageEdit, [s.id]: { ...e, title: ev.target.value } })} /><Textarea label="Summary" rows={2} value={e.summary} onChange={(ev) => setStageEdit({ ...stageEdit, [s.id]: { ...e, summary: ev.target.value } })} />
              <Button size="sm" variant="secondary" className="justify-self-end" disabled={!stageEdit[s.id]} onClick={() => run(() => saveStage({ ...s, ...e }), "Stage saved")}>Save stage {s.id}</Button></li>); })}</ul>) },
      ]} />
    </AdminPage>
  );
}
