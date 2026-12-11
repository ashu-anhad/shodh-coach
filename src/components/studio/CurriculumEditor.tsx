"use client";

import { closestCenter, DndContext, type DragEndEvent, KeyboardSensor, PointerSensor, useSensor, useSensors } from "@dnd-kit/core";
import { arrayMove, SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { Icon, type IconName } from "~/components/layout/Icon";
import { ActionMenu } from "~/components/ui/ActionMenu";
import { ChoiceCards, DialogActions, FormSection } from "~/components/ui/FormParts";
import { Badge } from "~/components/ui/Card";
import { Button } from "~/components/ui/Button";
import { ConfirmDialog } from "~/components/ui/ConfirmDialog";
import { Modal } from "~/components/ui/Modal";
import { Checkbox, Input, Textarea } from "~/components/ui/fields";
import { YouTubePlayer } from "~/components/learning/YouTubePlayer";
import { LessonFileUpload } from "./LessonFileUpload";
import { useCoursesBase } from "./courseBase";
import { SaveBar, useReportDirty } from "./EditorParts";
import { API_MODE } from "~/lib/api/mode";
import { useAppState } from "~/lib/hooks";
import { parseYouTubeId, youTubeWatchUrl } from "~/lib/youtube";
import { errorMessage } from "~/lib/services/base";
import { newLesson, newSection, saveCurriculum } from "~/lib/services/studio";
import { toast } from "~/lib/toast";
import type { Course, Lesson, Section } from "~/lib/types";

const TYPES: { value: Lesson["type"]; label: string }[] = [
  { value: "video", label: "Video" }, { value: "text", label: "Reading" }, { value: "pdf", label: "PDF" }, { value: "file", label: "Downloadable file" },
  { value: "quiz", label: "Quiz" }, { value: "assignment", label: "Assignment" }, { value: "live", label: "Live class" }, { value: "link", label: "External link" },
];
const typeLabel = (t: Lesson["type"]) => TYPES.find((x) => x.value === t)?.label ?? t;
const TYPE_ICON: Record<Lesson["type"], IconName> = { video: "video", text: "file", pdf: "file", file: "download", quiz: "help", assignment: "edit", live: "users", link: "external" };
const CONTENT_HINT: Record<Lesson["type"], string> = {
  video: "A YouTube video (Unlisted)", text: "What learners read", pdf: "A PDF learners open or download", file: "A file learners download",
  quiz: "Multiple-choice questions", assignment: "A task learners submit", live: "A live class", link: "A page on another website",
};

/**
 * A video lesson's YouTube link: accepts any YouTube link and keeps only the video id. A valid link shows YouTube's player as
 * a preview, and the length (and the title, for a new lesson) is taken from the video once it loads.
 */
function YouTubeField({ value, onChange, onVideoInfo }: { value?: string; onChange: (id: string | undefined) => void; onVideoInfo: (info: { durationSec: number; videoTitle: string }) => void }) {
  const [text, setText] = useState(value ? youTubeWatchUrl(value) : "");
  const [note, setNote] = useState("");
  const [problem, setProblem] = useState("");
  const id = parseYouTubeId(text);
  return (
    <div className="grid gap-2">
      <Input label="YouTube link" placeholder="https://youtu.be/…" hint="Upload the video to your channel as Unlisted, then paste its link here."
        error={text.trim() && !id ? "That is not a YouTube video link." : undefined} value={text}
        onChange={(e) => { setText(e.target.value); setNote(""); setProblem(""); onChange(parseYouTubeId(e.target.value) ?? undefined); }} />
      {id && (
        <>
          <YouTubePlayer key={id} videoId={id} title="Preview of the lesson video" onError={setProblem}
            onReady={(info) => { onVideoInfo(info); if (info.durationSec) setNote(`Length set from the video: ${Math.max(1, Math.round(info.durationSec / 60))} min.`); }} />
          {problem && <p role="alert" className="text-sm text-danger-800">{problem}</p>}
          {note && <p role="status" className="text-sm text-success-800">{note}</p>}
          <p className="text-xs text-muted">If this video&apos;s link is ever shared outside ShodhCoach: upload it again as a new Unlisted video, paste the new link here, and set the old one to Private.</p>
        </>
      )}
    </div>
  );
}

/** One lesson's settings. "Apply" keeps the change in the curriculum; quizzes and assignments can save at once and open their editor. */
function LessonEditor({ lesson, storedType, onApply, onApplyAndOpen, onSaveNow, onClose, saved }: {
  lesson: Lesson; saved: boolean; storedType?: Lesson["type"]; onApply: (l: Lesson) => void; onApplyAndOpen: (l: Lesson) => Promise<void>; onSaveNow: (l: Lesson) => Promise<void>; onClose: () => void;
}) {
  const [l, setL] = useState<Lesson>(lesson);
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<Lesson>) => setL((x) => ({ ...x, ...patch }));
  const assessment = l.type === "quiz" || l.type === "assignment";
  // On the real backend a file belongs to a saved lesson of that type, so a new lesson is saved first, in one click.
  const needsSave = API_MODE && storedType !== l.type;
  const saveFirst = (what: string) => (
    <div className="rounded-xl border border-dashed border-neutral-300 bg-surface p-4">
      <p className="font-semibold">{what}</p>
      <p className="text-sm text-muted">This lesson is new, so it is saved first. The rest of the curriculum is saved with it.</p>
      <Button type="button" size="sm" className="mt-2" loading={busy} onClick={async () => { setBusy(true); try { await onSaveNow(l); } finally { setBusy(false); } }}>Save lesson, then upload</Button>
    </div>
  );
  return (
    <form noValidate className="grid gap-4" onSubmit={(e) => { e.preventDefault(); onApply(l); }}>
      <FormSection icon="edit" tone="teal" title="Lesson">
        <Input label="Lesson title" value={l.title} onChange={(e) => set({ title: e.target.value })} autoFocus />
        <ChoiceCards legend="Type" name="lesson-type" columns={4} compact value={l.type} onChange={(type) => set({ type })} options={TYPES.map((t) => ({ value: t.value, label: t.label, icon: TYPE_ICON[t.value] }))} />
        <div className="max-w-48"><Input label="Length (minutes)" inputMode="numeric" value={String(l.durationMin)} onChange={(e) => set({ durationMin: Number(e.target.value) || 0 })} /></div>
      </FormSection>

      <FormSection icon={TYPE_ICON[l.type]} tone="marigold" title="Content" hint={CONTENT_HINT[l.type]}>
        {l.type === "video" && <YouTubeField value={l.youtubeId} onChange={(youtubeId) => set({ youtubeId })}
          onVideoInfo={({ durationSec, videoTitle }) => setL((x) => ({ ...x, ...(durationSec ? { durationMin: Math.max(1, Math.round(durationSec / 60)) } : {}), ...(x.title === "New lesson" && videoTitle ? { title: videoTitle.slice(0, 200) } : {}) }))} />}
        {(l.type === "pdf" || l.type === "file") && (needsSave ? saveFirst(l.type === "pdf" ? "PDF" : "File") : <LessonFileUpload lessonId={l.id} type={l.type} fileName={l.fileName} onChange={(fileName) => set({ fileName })} />)}
        {l.type === "text" && <Textarea label="Reading text" rows={6} value={l.body ?? ""} onChange={(e) => set({ body: e.target.value })} />}
        {l.type === "link" && <Input label="Link" placeholder="https://" value={l.url ?? ""} onChange={(e) => set({ url: e.target.value })} />}
        {assessment && <p className="text-sm">{l.type === "quiz" ? "Questions are written on the quiz page." : "The task and marking criteria are written on the assignment page."} {!saved && <span className="text-muted">&ldquo;Save and edit&rdquo; below also saves the rest of the curriculum.</span>}</p>}
        {l.type === "live" && <p className="text-sm text-muted">Link this lesson to a live session in Studio, Live sessions.</p>}
      </FormSection>

      <FormSection icon="lock" tone="rose" title="Access">
        <Checkbox label="Free preview: anyone can open this lesson" checked={l.isPreview} onChange={(e) => set({ isPreview: e.target.checked })} />
        <div className="max-w-64"><Input label="Opens after (days from joining)" hint="Leave empty to open at once." inputMode="numeric" value={l.dripDays ? String(l.dripDays) : ""} onChange={(e) => set({ dripDays: e.target.value ? Number(e.target.value) : undefined })} /></div>
      </FormSection>

      <DialogActions>
        <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
        <Button type="submit" variant={assessment ? "secondary" : "primary"}>Done</Button>
        {assessment && <Button type="button" loading={busy} onClick={async () => { setBusy(true); try { await onApplyAndOpen(l); } finally { setBusy(false); } }}>{l.type === "quiz" ? "Save and edit questions" : "Save and edit the task"}</Button>}
      </DialogActions>
    </form>
  );
}

function SortableLesson({ lesson, sections, sectionId, onEdit, onMove, onRemove, onShift, index, count, extra }: {
  lesson: Lesson; sections: Section[]; sectionId: string; index: number; count: number; extra: React.ReactNode;
  onEdit: () => void; onMove: (to: string) => void; onRemove: () => void; onShift: (d: -1 | 1) => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: lesson.id });
  return (
    <li ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition }} className={`flex flex-wrap items-center gap-2 rounded-md border bg-white p-2 ${isDragging ? "border-accent shadow-md" : "border-neutral-200"}`}>
      <button type="button" className="inline-flex min-h-tap min-w-tap cursor-grab items-center justify-center text-neutral-500" aria-label={`Drag to reorder ${lesson.title}. Press space, then use arrow keys.`} {...attributes} {...listeners}><Icon name="menu" className="size-5" /></button>
      <button type="button" onClick={onEdit} className="min-h-tap min-w-0 flex-1 rounded-md px-1 text-left hover:bg-neutral-50">
        <span className="font-medium">{lesson.title}</span>
        <span className="ml-2 inline-flex flex-wrap gap-1 align-middle"><Badge>{typeLabel(lesson.type)}</Badge>{lesson.isPreview && <Badge tone="success">Free preview</Badge>}{lesson.type === "video" && !lesson.youtubeId && <Badge tone="warning">No video yet</Badge>}</span>
        <span className="ml-2 text-sm text-muted">{lesson.durationMin} min</span>
        <span className="sr-only">. Edit lesson</span>
      </button>
      {extra}
      <ActionMenu size="sm" label="⋯" srLabel={`More for ${lesson.title}`} actions={[
        { label: "Edit", onSelect: onEdit },
        ...(index > 0 ? [{ label: "Move up", onSelect: () => onShift(-1) }] : []),
        ...(index < count - 1 ? [{ label: "Move down", onSelect: () => onShift(1) }] : []),
        ...sections.filter((s) => s.id !== sectionId).map((s) => ({ label: `Move to “${s.title}”`, onSelect: () => onMove(s.id) })),
        { label: "Remove lesson", danger: true, onSelect: onRemove },
      ]}><span aria-hidden="true" className="px-1 text-lg leading-none">⋯</span></ActionMenu>
    </li>
  );
}

function SortableSection({ section, sections, index, onChange, onRemove, onShift, onEditLesson, onAddLesson, onRemoveLesson, lessonExtra }: {
  section: Section; sections: Section[]; index: number; onChange: (s: Section, move?: { lessonId: string; to: string }) => void; onRemove: () => void; onShift: (d: -1 | 1) => void;
  onEditLesson: (id: string) => void; onAddLesson: () => void; onRemoveLesson: (l: Lesson) => void; lessonExtra: (l: Lesson) => React.ReactNode;
}) {
  const { attributes, listeners, setNodeRef, transform, transition } = useSortable({ id: section.id });
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));
  const [confirm, setConfirm] = useState(false);
  const reorder = (e: DragEndEvent) => {
    const from = section.lessons.findIndex((l) => l.id === e.active.id);
    const to = section.lessons.findIndex((l) => l.id === e.over?.id);
    if (from >= 0 && to >= 0 && from !== to) onChange({ ...section, lessons: arrayMove(section.lessons, from, to) });
  };
  return (
    <li ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition }} className="rounded-lg border border-neutral-300 bg-neutral-50 p-3">
      <div className="flex flex-wrap items-end gap-2">
        <button type="button" className="inline-flex min-h-tap min-w-tap cursor-grab items-center justify-center text-neutral-500" aria-label={`Drag to reorder section ${section.title}. Press space, then use arrow keys.`} {...attributes} {...listeners}><Icon name="menu" className="size-5" /></button>
        <div className="min-w-48 flex-1"><Input label={`Section ${index + 1} title`} value={section.title} onChange={(e) => onChange({ ...section, title: e.target.value })} /></div>
        <ActionMenu size="md" label="⋯" srLabel={`More for section ${section.title}`} actions={[
          ...(index > 0 ? [{ label: "Move section up", onSelect: () => onShift(-1) }] : []),
          ...(index < sections.length - 1 ? [{ label: "Move section down", onSelect: () => onShift(1) }] : []),
          ...(sections.length > 1 ? [{ label: "Remove section", hint: section.lessons.length ? `And its ${section.lessons.length} lessons` : undefined, danger: true, onSelect: () => setConfirm(true) }] : []),
        ]}><span aria-hidden="true" className="px-1 text-lg leading-none">⋯</span></ActionMenu>
      </div>
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={reorder}>
        <SortableContext items={section.lessons.map((l) => l.id)} strategy={verticalListSortingStrategy}>
          <ul className="mt-3 grid gap-2" aria-label={`Lessons in ${section.title}`}>
            {section.lessons.map((l, i) => (
              <SortableLesson key={l.id} lesson={l} sections={sections} sectionId={section.id} index={i} count={section.lessons.length} onEdit={() => onEditLesson(l.id)} extra={lessonExtra(l)}
                onShift={(d) => onChange({ ...section, lessons: arrayMove(section.lessons, i, i + d) })}
                onRemove={() => onRemoveLesson(l)}
                onMove={(to) => onChange(section, { lessonId: l.id, to })} />
            ))}
          </ul>
        </SortableContext>
      </DndContext>
      {section.lessons.length === 0 && <p className="mt-2 text-sm text-muted">No lessons in this section yet.</p>}
      <Button className="mt-3" size="sm" variant="secondary" onClick={onAddLesson}>+ Add lesson<span className="sr-only"> to {section.title}</span></Button>
      <ConfirmDialog open={confirm} title="Remove this section?" confirmLabel="Remove section" danger onClose={() => setConfirm(false)} onConfirm={() => { setConfirm(false); onRemove(); }}>
        <p>“{section.title}” and its {section.lessons.length} {section.lessons.length === 1 ? "lesson" : "lessons"} will be removed when you save the curriculum.</p>
      </ConfirmDialog>
    </li>
  );
}

/** Drag-and-drop curriculum (FR-INS-05). Every drag also has menu items to move up, down or to another section, so it works without a mouse. */
export function CurriculumEditor({ course }: { course: Course }) {
  const router = useRouter();
  const base = useCoursesBase();
  const quizzes = useAppState((s) => s.quizzes);
  const assignments = useAppState((s) => s.assignments);
  const [sections, setSections] = useState<Section[]>(() => structuredClone(course.sections));
  const [editing, setEditing] = useState<string | null>(null);
  const [removing, setRemoving] = useState<Lesson | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));
  const dirty = JSON.stringify(sections) !== JSON.stringify(course.sections);
  useReportDirty("curriculum", dirty);
  const savedIds = new Set(course.sections.flatMap((s) => s.lessons.map((l) => l.id)));
  const editingLesson = sections.flatMap((s) => s.lessons).find((l) => l.id === editing);
  const hasLearners = course.status === "published" || course.status === "unlisted" || course.status === "archived";

  // After a save, take the saved curriculum back: the save adds quiz and assignment ids, and the server may set video lengths.
  const justSaved = useRef(false);
  useEffect(() => {
    if (!justSaved.current) return;
    justSaved.current = false;
    setSections(structuredClone(course.sections));
  }, [course.sections]);

  const save = async (next = sections) => {
    setBusy(true);
    setError("");
    try { justSaved.current = true; await saveCurriculum(course.id, next); toast.success("Curriculum saved"); return true; } catch (e) { justSaved.current = false; setError(errorMessage(e)); return false; } finally { setBusy(false); }
  };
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
  const replace = (l: Lesson) => sections.map((s) => ({ ...s, lessons: s.lessons.map((x) => (x.id === l.id ? l : x)) }));
  const addLesson = (sectionId: string) => {
    const l = newLesson("video");
    setSections((all) => all.map((s) => (s.id === sectionId ? { ...s, lessons: [...s.lessons, l] } : s)));
    setEditing(l.id);
  };
  const removeLesson = (l: Lesson) => setSections((all) => all.map((s) => ({ ...s, lessons: s.lessons.filter((x) => x.id !== l.id) })));

  /** For quiz and assignment lessons: how far along their content is, with a direct link once it exists. */
  const lessonExtra = (l: Lesson) => {
    if (l.type === "quiz") {
      const q = quizzes.find((x) => x.id === l.quizId);
      if (!q) return null;
      return <><Badge tone={q.questions.length ? "neutral" : "warning"}>{q.questions.length ? `${q.questions.length} questions` : "No questions yet"}</Badge><Button size="sm" variant="ghost" href={`${base}/${course.id}/quiz/${q.id}`}>Questions<span className="sr-only"> for {l.title}</span></Button></>;
    }
    if (l.type === "assignment") {
      const a = assignments.find((x) => x.id === l.assignmentId);
      if (!a) return null;
      return <Button size="sm" variant="ghost" href={`${base}/${course.id}/assignment/${a.id}`}>Task<span className="sr-only"> for {l.title}</span></Button>;
    }
    return null;
  };

  /** Applies the lesson, saves the whole curriculum, then opens the quiz or assignment it created. */
  const applyAndOpen = async (l: Lesson) => {
    const next = replace(l);
    setSections(next);
    if (!(await save(next))) return;
    setEditing(null);
    // Saving gives a new quiz or assignment the id `qz-<lesson>` or `as-<lesson>` (browser and server alike).
    if (l.type === "quiz") router.push(`${base}/${course.id}/quiz/${l.quizId ?? `qz-${l.id}`}`);
    if (l.type === "assignment") router.push(`${base}/${course.id}/assignment/${l.assignmentId ?? `as-${l.id}`}`);
  };

  return (
    <div className="grid gap-3">
      <p className="text-sm text-muted">Drag lessons and sections to reorder them, or use the ⋯ menu. Click a lesson to edit it. Changes are kept here until you save.</p>
      {error && <p role="alert" className="rounded-md bg-danger-50 p-3 text-sm text-danger-800">{error}</p>}
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={reorder}>
        <SortableContext items={sections.map((s) => s.id)} strategy={verticalListSortingStrategy}>
          <ol className="grid gap-3" aria-label="Sections">
            {sections.map((s, i) => (
              <SortableSection key={s.id} section={s} sections={sections} index={i} onChange={(sec, move) => change(i, sec, move)} onEditLesson={setEditing} lessonExtra={lessonExtra}
                onAddLesson={() => addLesson(s.id)} onRemoveLesson={(l) => (hasLearners && savedIds.has(l.id) ? setRemoving(l) : removeLesson(l))}
                onRemove={() => setSections(sections.filter((x) => x.id !== s.id))} onShift={(d) => setSections(arrayMove(sections, i, i + d))} />
            ))}
          </ol>
        </SortableContext>
      </DndContext>
      <Button variant="secondary" className="self-start" onClick={() => setSections([...sections, newSection()])}>+ Add section</Button>
      <SaveBar type="button" dirty={dirty} busy={busy} label="Save curriculum" onSave={() => void save()} onDiscard={() => setSections(structuredClone(course.sections))} />

      <Modal size="lg" open={!!editingLesson} onClose={() => setEditing(null)} title={editingLesson && !savedIds.has(editingLesson.id) ? "New lesson" : "Edit lesson"}>
        {editingLesson && <LessonEditor key={editingLesson.id} lesson={editingLesson} saved={!dirty} onClose={() => setEditing(null)} onApplyAndOpen={applyAndOpen}
          storedType={course.sections.flatMap((s) => s.lessons).find((x) => x.id === editingLesson.id)?.type}
          onSaveNow={async (l) => { const next = replace(l); setSections(next); await save(next); }}
          onApply={(l) => { setSections(replace(l)); setEditing(null); }} />}
      </Modal>
      <ConfirmDialog open={!!removing} title="Remove this lesson?" confirmLabel="Remove lesson" danger onClose={() => setRemoving(null)} onConfirm={() => { if (removing) removeLesson(removing); setRemoving(null); }}>
        <p>Learners can already see “{removing?.title}”. When you save, their progress, quiz attempts and submissions for this lesson are deleted.</p>
      </ConfirmDialog>
    </div>
  );
}
