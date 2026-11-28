"use client";

import { closestCenter, DndContext, type DragEndEvent, KeyboardSensor, PointerSensor, useSensor, useSensors } from "@dnd-kit/core";
import { arrayMove, SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";

import { Icon } from "~/components/layout/Icon";
import { Badge } from "~/components/ui/Card";
import { Button } from "~/components/ui/Button";
import { Modal } from "~/components/ui/Modal";
import { Checkbox, Input, Select, Textarea } from "~/components/ui/fields";
import { useAppState } from "~/lib/hooks";
import { errorMessage } from "~/lib/services/base";
import { newLesson, newSection, saveCurriculum } from "~/lib/services/studio";
import { toast } from "~/lib/toast";
import type { Course, Lesson, Section } from "~/lib/types";

const TYPES: { value: Lesson["type"]; label: string }[] = [
  { value: "video", label: "Video" }, { value: "text", label: "Reading" }, { value: "pdf", label: "PDF" }, { value: "file", label: "Downloadable file" },
  { value: "quiz", label: "Quiz" }, { value: "assignment", label: "Assignment" }, { value: "live", label: "Live class" }, { value: "link", label: "External link" },
];
const typeLabel = (t: Lesson["type"]) => TYPES.find((x) => x.value === t)?.label ?? t;

/** The "uploaded" video: a progress bar that runs for about two seconds, then keeps the file name. */
function VideoUpload({ name, onDone }: { name?: string; onDone: (name: string) => void }) {
  const [file, setFile] = useState("");
  const [pct, setPct] = useState(0);
  useEffect(() => {
    if (!file || pct >= 100) return;
    const t = setTimeout(() => setPct((p) => Math.min(100, p + 10)), 200);
    return () => clearTimeout(t);
  }, [file, pct]);
  const reported = useRef("");
  const onDoneRef = useRef(onDone);
  useEffect(() => { onDoneRef.current = onDone; });
  useEffect(() => {
    if (file && pct >= 100 && reported.current !== file) {
      reported.current = file; // report each upload once, or the parent's state change would re-run this
      onDoneRef.current(file);
    }
  }, [file, pct]);
  return (
    <div>
      <label htmlFor="video-file" className="block font-medium">Video file</label>
      <input id="video-file" type="file" accept="video/*" className="mt-1 block min-h-tap" onChange={(e) => { const f = e.target.files?.[0]; if (f) { setFile(f.name); setPct(0); } }} />
      {file && pct < 100 && <div className="mt-2" role="progressbar" aria-label={`Uploading ${file}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}><div className="h-2 overflow-hidden rounded bg-neutral-200"><div className="h-full bg-accent transition-all" style={{ width: `${pct}%` }} /></div><p className="text-sm text-muted">Uploading {file}… {pct}%</p></div>}
      {name && (!file || pct >= 100) && <p className="mt-1 text-sm text-success" role="status">Uploaded: {name}</p>}
      {!name && !file && <p className="mt-1 text-sm text-muted">No video yet. The prototype keeps only the file name; Mux handles the real upload and processing.</p>}
    </div>
  );
}

function LessonEditor({ course, lesson, onSave, onClose }: { course: Course; lesson: Lesson; onSave: (l: Lesson) => void; onClose: () => void }) {
  const quizExists = useAppState((s) => s.quizzes.some((q) => q.id === lesson.quizId));
  const assignmentExists = useAppState((s) => s.assignments.some((a) => a.id === lesson.assignmentId));
  const [l, setL] = useState<Lesson>(lesson);
  const set = (patch: Partial<Lesson>) => setL((x) => ({ ...x, ...patch }));
  return (
    <form noValidate className="grid gap-3" onSubmit={(e) => { e.preventDefault(); onSave(l); }}>
      <Input label="Lesson title" value={l.title} onChange={(e) => set({ title: e.target.value })} />
      <Select label="Type" value={l.type} onChange={(e) => set({ type: e.target.value as Lesson["type"] })} options={TYPES} />
      <Input label="Length (minutes)" inputMode="numeric" value={String(l.durationMin)} onChange={(e) => set({ durationMin: Number(e.target.value) || 0 })} />
      {l.type === "video" && <VideoUpload name={l.videoName} onDone={(n) => set({ videoName: n })} />}
      {l.type === "text" && <Textarea label="Reading text" rows={6} value={l.body ?? ""} onChange={(e) => set({ body: e.target.value })} />}
      {l.type === "link" && <Input label="Link" placeholder="https://" value={l.url ?? ""} onChange={(e) => set({ url: e.target.value })} />}
      {l.type === "quiz" && <p className="text-sm">{quizExists ? <Link className="underline" href={`/studio/courses/${course.id}/quiz/${l.quizId}`}>Edit the questions</Link> : "Save the curriculum first. The quiz is created then, and you can add its questions."}</p>}
      {l.type === "assignment" && <p className="text-sm">{assignmentExists ? <Link className="underline" href={`/studio/courses/${course.id}/assignment/${l.assignmentId}`}>Edit the task and marking criteria</Link> : "Save the curriculum first. The assignment is created then."}</p>}
      <Checkbox label="Free preview: anyone can watch this lesson" checked={l.isPreview} onChange={(e) => set({ isPreview: e.target.checked })} />
      <Input label="Opens after (days from enrolment)" hint="Leave empty to open at once." inputMode="numeric" value={l.dripDays ? String(l.dripDays) : ""} onChange={(e) => set({ dripDays: e.target.value ? Number(e.target.value) : undefined })} />
      <div className="flex gap-2"><Button type="submit">Apply</Button><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button></div>
    </form>
  );
}

function SortableLesson({ lesson, sections, sectionId, onEdit, onMove, onRemove, onShift, index, count }: {
  lesson: Lesson; sections: Section[]; sectionId: string; index: number; count: number;
  onEdit: () => void; onMove: (to: string) => void; onRemove: () => void; onShift: (d: -1 | 1) => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: lesson.id });
  return (
    <li ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition }} className={`flex flex-wrap items-center gap-2 rounded-md border bg-white p-2 ${isDragging ? "border-accent shadow-md" : "border-neutral-200"}`}>
      <button type="button" className="inline-flex min-h-tap min-w-tap cursor-grab items-center justify-center" aria-label={`Drag to reorder ${lesson.title}. Press space, then use arrow keys.`} {...attributes} {...listeners}><Icon name="menu" className="size-5" /></button>
      <span className="min-w-0 flex-1"><span className="font-medium">{lesson.title}</span> <Badge>{typeLabel(lesson.type)}</Badge> {lesson.isPreview && <Badge tone="success">Preview</Badge>} {lesson.type === "video" && !lesson.videoName && <Badge tone="warning">No video</Badge>}<span className="ml-2 text-sm text-muted">{lesson.durationMin} min</span></span>
      <Button size="sm" variant="ghost" disabled={index === 0} onClick={() => onShift(-1)}>Up<span className="sr-only">: move {lesson.title} up</span></Button>
      <Button size="sm" variant="ghost" disabled={index === count - 1} onClick={() => onShift(1)}>Down<span className="sr-only">: move {lesson.title} down</span></Button>
      {sections.length > 1 && <Select label={`Move ${lesson.title} to`} hideLabel value={sectionId} onChange={(e) => onMove(e.target.value)} options={sections.map((s) => ({ value: s.id, label: s.title }))} />}
      <Button size="sm" variant="secondary" onClick={onEdit}>Edit<span className="sr-only"> {lesson.title}</span></Button>
      <Button size="sm" variant="ghost" onClick={onRemove}>Remove<span className="sr-only"> {lesson.title}</span></Button>
    </li>
  );
}

function SortableSection({ section, sections, index, onChange, onRemove, onShift, onEditLesson }: {
  section: Section; sections: Section[]; index: number; onChange: (s: Section, move?: { lessonId: string; to: string }) => void; onRemove: () => void; onShift: (d: -1 | 1) => void; onEditLesson: (id: string) => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition } = useSortable({ id: section.id });
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));
  const [add, setAdd] = useState<Lesson["type"]>("video");
  const [confirm, setConfirm] = useState(false);
  const reorder = (e: DragEndEvent) => {
    const from = section.lessons.findIndex((l) => l.id === e.active.id);
    const to = section.lessons.findIndex((l) => l.id === e.over?.id);
    if (from >= 0 && to >= 0 && from !== to) onChange({ ...section, lessons: arrayMove(section.lessons, from, to) });
  };
  return (
    <li ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition }} className="rounded-lg border border-neutral-300 bg-neutral-50 p-3">
      <div className="flex flex-wrap items-end gap-2">
        <button type="button" className="inline-flex min-h-tap min-w-tap cursor-grab items-center justify-center" aria-label={`Drag to reorder section ${section.title}. Press space, then use arrow keys.`} {...attributes} {...listeners}><Icon name="menu" className="size-5" /></button>
        <div className="min-w-48 flex-1"><Input label={`Section ${index + 1} title`} value={section.title} onChange={(e) => onChange({ ...section, title: e.target.value })} /></div>
        <Button size="sm" variant="ghost" disabled={index === 0} onClick={() => onShift(-1)}>Up<span className="sr-only">: move section {section.title} up</span></Button>
        <Button size="sm" variant="ghost" disabled={index === sections.length - 1} onClick={() => onShift(1)}>Down<span className="sr-only">: move section {section.title} down</span></Button>
        {confirm ? <><Button size="sm" variant="danger" onClick={onRemove}>Yes, remove section</Button><Button size="sm" variant="ghost" onClick={() => setConfirm(false)}>Keep</Button></> : <Button size="sm" variant="ghost" onClick={() => setConfirm(true)}>Remove section<span className="sr-only"> {section.title}</span></Button>}
      </div>
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={reorder}>
        <SortableContext items={section.lessons.map((l) => l.id)} strategy={verticalListSortingStrategy}>
          <ul className="mt-3 grid gap-2" aria-label={`Lessons in ${section.title}`}>
            {section.lessons.map((l, i) => (
              <SortableLesson key={l.id} lesson={l} sections={sections} sectionId={section.id} index={i} count={section.lessons.length} onEdit={() => onEditLesson(l.id)}
                onShift={(d) => onChange({ ...section, lessons: arrayMove(section.lessons, i, i + d) })}
                onRemove={() => onChange({ ...section, lessons: section.lessons.filter((x) => x.id !== l.id) })}
                onMove={(to) => onChange(section, { lessonId: l.id, to })} />
            ))}
          </ul>
        </SortableContext>
      </DndContext>
      <div className="mt-3 flex flex-wrap items-end gap-2">
        <Select label="New lesson type" value={add} onChange={(e) => setAdd(e.target.value as Lesson["type"])} options={TYPES} />
        <Button size="sm" variant="secondary" onClick={() => onChange({ ...section, lessons: [...section.lessons, newLesson(add)] })}>Add lesson<span className="sr-only"> to {section.title}</span></Button>
      </div>
    </li>
  );
}

/** Drag-and-drop curriculum (FR-INS-05). Every drag also has Up and Down buttons, so it works without a mouse. */
export function CurriculumEditor({ course }: { course: Course }) {
  const [sections, setSections] = useState<Section[]>(() => structuredClone(course.sections));
  const [editing, setEditing] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));
  const dirty = JSON.stringify(sections) !== JSON.stringify(course.sections);
  const editingLesson = sections.flatMap((s) => s.lessons).find((l) => l.id === editing);

  const reorder = (e: DragEndEvent) => {
    const from = sections.findIndex((s) => s.id === e.active.id);
    const to = sections.findIndex((s) => s.id === e.over?.id);
    if (from >= 0 && to >= 0 && from !== to) setSections(arrayMove(sections, from, to));
  };
  const change = (i: number, s: Section, move?: { lessonId: string; to: string }) => {
    setSections((all) => {
      const next = all.map((x, j) => (j === i ? s : x));
      if (!move) return next;
      const lesson = all[i].lessons.find((l) => l.id === move.lessonId);
      if (!lesson) return next;
      return next.map((x) => (x.id === s.id ? { ...x, lessons: x.lessons.filter((l) => l.id !== move.lessonId) } : x.id === move.to ? { ...x, lessons: [...x.lessons, lesson] } : x));
    });
  };

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Button onClick={async () => { setBusy(true); setError(""); try { await saveCurriculum(course.id, sections); toast.success("Curriculum saved"); } catch (e) { setError(errorMessage(e)); } finally { setBusy(false); } }} loading={busy} disabled={!dirty}>Save curriculum</Button>
        <Button variant="secondary" onClick={() => setSections([...sections, newSection()])}>Add section</Button>
        {dirty ? <span className="text-sm text-warning-800" role="status">Unsaved changes</span> : <span className="text-sm text-muted" role="status">All changes saved</span>}
      </div>
      {error && <p role="alert" className="mb-3 rounded-md bg-danger-50 p-3 text-sm text-danger-800">{error}</p>}
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={reorder}>
        <SortableContext items={sections.map((s) => s.id)} strategy={verticalListSortingStrategy}>
          <ol className="grid gap-3" aria-label="Sections">
            {sections.map((s, i) => (
              <SortableSection key={s.id} section={s} sections={sections} index={i} onChange={(sec, move) => change(i, sec, move)} onEditLesson={setEditing}
                onRemove={() => setSections(sections.filter((x) => x.id !== s.id))} onShift={(d) => setSections(arrayMove(sections, i, i + d))} />
            ))}
          </ol>
        </SortableContext>
      </DndContext>
      <Modal open={!!editingLesson} onClose={() => setEditing(null)} title="Edit lesson">
        {editingLesson && <LessonEditor key={editingLesson.id} course={course} lesson={editingLesson} onClose={() => setEditing(null)} onSave={(l) => { setSections((all) => all.map((s) => ({ ...s, lessons: s.lessons.map((x) => (x.id === l.id ? l : x)) }))); setEditing(null); }} />}
      </Modal>
    </div>
  );
}
