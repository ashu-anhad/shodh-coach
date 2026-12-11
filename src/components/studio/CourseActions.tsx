"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { ActionMenu, type MenuAction } from "~/components/ui/ActionMenu";
import { Button, type ButtonSize } from "~/components/ui/Button";
import { ConfirmDialog } from "~/components/ui/ConfirmDialog";
import { Textarea } from "~/components/ui/fields";
import { type CourseAction, mayDo, needsReadiness } from "~/lib/courseLifecycle";
import { useAppState, useCurrentUser } from "~/lib/hooks";
import { can } from "~/lib/permissions";
import { errorMessage } from "~/lib/services/base";
import { deleteCourse, duplicateCourse, setCourseStatus } from "~/lib/services/studio";
import { courseReadiness, type EditorStep } from "~/lib/studio";
import { toast } from "~/lib/toast";
import type { Course } from "~/lib/types";
import { useCoursesBase } from "./courseBase";

type Dialog = CourseAction | "delete" | null;

/** What each action is called, what the dialog says will happen, and the message afterwards. */
function copy(action: CourseAction, course: Course): { button: string; title: string; body: string; done: string; danger?: boolean } {
  switch (action) {
    case "submit": return { button: "Submit for review", title: "Submit for review?", body: "A content manager will check the course and publish it. While it waits you can take it back to make changes.", done: "Submitted for review" };
    case "withdraw": return { button: "Take back to edit", title: "Take this course back from review?", body: "It goes back to Draft so you can change it. Submit it again when you are ready.", done: "Back in Draft" };
    case "approve": return { button: "Approve and publish", title: "Approve and publish?", body: "The course goes live in the catalogue straight away and the instructors are told.", done: "Course published" };
    case "reject": return { button: "Send back", title: "Send back to the instructor", body: "The course goes back to Draft with your note, and the instructors are told.", done: "Sent back to the instructor" };
    case "publish": return course.status === "unlisted"
      ? { button: "Publish again", title: "Publish this course again?", body: "It returns to the catalogue and search, open for enrolment.", done: "Course is live again" }
      : { button: "Publish", title: "Publish this course?", body: "It appears in the catalogue and search straight away, and anyone can enrol or buy it.", done: "Course published" };
    case "unpublish": return { button: "Unlist", title: "Unlist this course?", body: "It leaves the catalogue and search. People with the link can still see and buy it, and enrolled learners keep access. You can publish it again at any time.", done: "Course unlisted" };
    case "archive": return { button: "Archive", title: "Archive this course?", body: "Nobody new can enrol or buy it, and it leaves the catalogue. Enrolled learners keep access. You can restore it to Draft later.", done: "Course archived", danger: true };
    case "restore": return { button: "Restore to draft", title: "Restore this course to Draft?", body: "It becomes a Draft again. Publish it when it is ready.", done: "Restored to Draft" };
  }
}

const STEP_LABEL: Record<EditorStep, string> = { basics: "Basics", curriculum: "Curriculum", pricing: "Pricing", page: "Course page" };

/** The order the main button is chosen in, per status: the one thing this person most likely wants to do next. */
const PRIMARY: CourseAction[] = ["approve", "publish", "submit", "withdraw", "restore"];

/**
 * The main button and the "More" menu for a course, wherever it is shown (list row or editor header).
 * Only actions the lifecycle allows for this person and status are offered; each change asks first.
 */
export function CourseActions({ course, size = "md", onGoToStep, previewButton = false, extraPrimary, onlyWhenReady = false }: {
  course: Course;
  size?: ButtonSize;
  /** In the editor: jump to the step where a readiness problem is fixed. */
  onGoToStep?: (step: EditorStep) => void;
  /** Show "Preview as learner" as its own button (the editor header) instead of inside the More menu. */
  previewButton?: boolean;
  /** Shown before the main button, e.g. "Edit" in the list. */
  extraPrimary?: React.ReactNode;
  /** In the list: leave out Publish, Submit and Approve until the course is ready (the editor explains what is missing). */
  onlyWhenReady?: boolean;
}) {
  const router = useRouter();
  const base = useCoursesBase();
  const { user } = useCurrentUser();
  const quizzes = useAppState((s) => s.quizzes);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (!user) return null;

  const who = { manage: can(user, "course.manage"), team: course.instructorIds.includes(user.id) };
  const allowed = (["submit", "withdraw", "approve", "reject", "publish", "unpublish", "archive", "restore"] as CourseAction[]).filter((a) => mayDo(course.status, a, who));
  const ready = courseReadiness({ quizzes }, course);
  const primary = PRIMARY.find((a) => allowed.includes(a) && !(onlyWhenReady && needsReadiness(a) && !ready.ok));
  const canDelete = (course.status === "draft" && (who.team || who.manage)) || (course.status === "archived" && who.manage);

  const open = (d: Dialog) => { setDialog(d); setError(""); setNote(""); };
  const close = () => { if (!busy) setDialog(null); };
  const run = async (fn: () => Promise<unknown>, done: string, after?: () => void) => {
    setBusy(true);
    setError("");
    try { await fn(); toast.success(done); setDialog(null); after?.(); } catch (e) { setError(errorMessage(e)); } finally { setBusy(false); }
  };

  const preview = () => window.open(`/courses/${course.slug}?preview=1`, "_blank", "noopener");
  const menu: MenuAction[] = [
    ...(previewButton ? [] : [{ label: "Preview as learner", hint: "Opens in a new tab", onSelect: preview }]),
    ...(course.status === "published" || course.status === "unlisted" ? [{ label: "View the course page", hint: "Opens in a new tab", onSelect: () => window.open(`/courses/${course.slug}`, "_blank", "noopener") }] : []),
    { label: "Duplicate", hint: "A new draft with the same content", onSelect: async () => {
      try { const c = await duplicateCourse(course.id); toast.success("Copy created. Videos and files need uploading again."); router.push(`${base}/${c.id}`); } catch (e) { toast.error(errorMessage(e)); }
    } },
    ...allowed.filter((a) => a !== primary && a !== "reject" && !(onlyWhenReady && needsReadiness(a) && !ready.ok)).map((a) => ({ label: copy(a, course).button, onSelect: () => open(a), danger: copy(a, course).danger })),
    ...(canDelete ? [{ label: "Delete", hint: "Only if nobody has joined or bought it", danger: true, onSelect: () => open("delete") }] : []),
  ];

  const action = dialog && dialog !== "delete" ? dialog : null;
  const blocked = action && needsReadiness(action) && !ready.ok;
  const text = action ? copy(action, course) : null;

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        {extraPrimary}
        {previewButton && <Button size={size} variant="secondary" onClick={preview}>Preview as learner<span className="sr-only"> (opens in a new tab)</span></Button>}
        {primary && <Button size={size} onClick={() => open(primary)}>{copy(primary, course).button}<span className="sr-only">: {course.title}</span></Button>}
        {allowed.includes("reject") && <Button size={size} variant="secondary" onClick={() => open("reject")}>Send back<span className="sr-only">: {course.title}</span></Button>}
        <ActionMenu size={size} actions={menu} srLabel={`actions for ${course.title}`} />
      </div>

      {action && text && (
        <ConfirmDialog open title={blocked ? "Not ready yet" : text.title} confirmLabel={text.button} danger={text.danger} busy={busy} error={error}
          disabled={!!blocked || (action === "reject" && note.trim().length < 5)} onClose={close}
          onConfirm={() => void run(() => setCourseStatus(course.id, action, action === "reject" ? note : undefined), text.done)}>
          {blocked ? (
            <>
              <p>Finish these first, then try again:</p>
              <ul className="grid gap-2">
                {ready.items.map((i) => (
                  <li key={i.text} className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-neutral-200 p-2 text-sm">
                    <span>{i.text}</span>
                    {onGoToStep ? <Button size="sm" variant="ghost" onClick={() => { setDialog(null); onGoToStep(i.step); }}>Go to {STEP_LABEL[i.step]}</Button> : <Button size="sm" variant="ghost" href={`${base}/${course.id}?step=${i.step}`}>Go to {STEP_LABEL[i.step]}</Button>}
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <>
              <p><strong>{course.title}</strong></p>
              <p>{text.body}</p>
              {action === "reject" && <Textarea label="What needs to change?" hint="The instructors see this note. At least 5 characters." rows={4} value={note} onChange={(e) => setNote(e.target.value)} />}
            </>
          )}
        </ConfirmDialog>
      )}

      <ConfirmDialog open={dialog === "delete"} title="Delete this course for good?" confirmLabel="Delete course" danger busy={busy} error={error} onClose={close}
        onConfirm={() => void run(() => deleteCourse(course.id), "Course deleted", () => router.push(base))}>
        <p><strong>{course.title}</strong></p>
        <p>This removes the course with its lessons, quizzes, assignments and uploaded videos and files. It cannot be undone.</p>
        <p className="text-sm text-muted">A course that learners have joined or bought cannot be deleted. Archive it instead.</p>
      </ConfirmDialog>
    </>
  );
}
