"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";

import { ForbiddenPage, NotFoundPage } from "~/components/layout/ErrorPages";
import { useCoursesBase } from "~/components/studio/courseBase";
import { useStudioLoaded } from "~/lib/api/client";
import { API_MODE } from "~/lib/api/mode";
import { PageHeader } from "~/components/layout/PageHeader";
import { PageTitle } from "~/components/layout/PageTitle";
import { Button } from "~/components/ui/Button";
import { Input, Textarea } from "~/components/ui/fields";
import { FormSection } from "~/components/ui/FormParts";
import { useAppState, useCurrentUser } from "~/lib/hooks";
import { errorMessage } from "~/lib/services/base";
import { saveAssignment } from "~/lib/services/studio";
import { canEditCourse } from "~/lib/studio";
import { toast } from "~/lib/toast";
import type { Assignment } from "~/lib/types";

function Builder({ initial }: { initial: Assignment }) {
  const [a, setA] = useState<Assignment>(structuredClone(initial));
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <form noValidate className="grid max-w-2xl gap-4" onSubmit={async (e) => { e.preventDefault(); setBusy(true); setError(""); try { await saveAssignment(a); toast.success("Assignment saved"); } catch (err) { setError(errorMessage(err)); } finally { setBusy(false); } }}>
      {error && <p role="alert" className="rounded-xl bg-danger-50 p-3 text-sm text-danger-800">{error}</p>}
      <FormSection icon="edit" tone="teal" title="The task" hint="What learners should do">
        <Textarea label="The task" hideLabel rows={6} hint="What should learners do, and how long should the answer be?" value={a.brief} onChange={(e) => setA({ ...a, brief: e.target.value })} />
      </FormSection>
      <FormSection icon="award" tone="marigold" title="Marking criteria" hint="Each is scored 0 to 5 when you grade; the grade is the total as a percentage">
        <ol className="grid gap-2">
          {a.rubric.map((r, i) => (
            <li key={i} className="flex items-center gap-2 rounded-xl border border-neutral-200 py-1 pr-2 pl-3">
              <span aria-hidden="true" className="inline-flex size-7 shrink-0 items-center justify-center rounded-lg bg-highlight-50 text-xs font-bold text-highlight-fg ring-1 ring-highlight/40">{i + 1}</span>
              <div className="flex-1"><Input label={`Criterion ${i + 1}`} hideLabel placeholder="e.g. Clear argument with evidence" value={r} onChange={(e) => setA({ ...a, rubric: a.rubric.map((x, j) => (j === i ? e.target.value : x)) })} /></div>
              {a.rubric.length > 1 && <Button type="button" size="sm" variant="ghost" onClick={() => setA({ ...a, rubric: a.rubric.filter((_, j) => j !== i) })}>Remove<span className="sr-only"> criterion {i + 1}</span></Button>}
            </li>
          ))}
        </ol>
        <Button type="button" size="sm" variant="secondary" className="self-start" onClick={() => setA({ ...a, rubric: [...a.rubric, ""] })}>+ Add a criterion</Button>
      </FormSection>
      <FormSection icon="download" tone="rose" title="Submission">
        <div className="max-w-48"><Input label="Largest file (MB)" inputMode="numeric" value={String(a.maxMb)} onChange={(e) => setA({ ...a, maxMb: Number(e.target.value) || 0 })} /></div>
      </FormSection>
      <div className="sticky bottom-0 z-10 -mx-1 flex items-center justify-end gap-2 border-t border-neutral-200 bg-white/95 px-1 py-3 backdrop-blur">
        <Button type="submit" loading={busy}>Save assignment</Button>
      </div>
    </form>
  );
}

export default function AssignmentBuilderPage() {
  const { id, assignmentId } = useParams<{ id: string; assignmentId: string }>();
  const { user } = useCurrentUser();
  const course = useAppState((s) => s.courses.find((c) => c.id === id));
  const base = useCoursesBase();
  const loaded = useStudioLoaded();
  const a = useAppState((s) => s.assignments.find((x) => x.id === assignmentId && x.courseId === id));
  if (API_MODE && !loaded) return <p role="status" className="py-10 text-center text-muted">Loading…</p>;
  if (!course || !a) return <NotFoundPage />;
  if (!canEditCourse(user, course)) return <ForbiddenPage />;
  return (
    <>
      <PageTitle>{`Assignment: ${a.title}`}</PageTitle>
      <nav aria-label="Breadcrumb" className="mb-3 text-sm"><Link href={`${base}/${id}?step=curriculum`} className="text-muted underline hover:text-text">← Back to {course.title}: Curriculum</Link></nav>
      <PageHeader title={`Assignment: ${a.title}`} />
      <Builder key={a.id} initial={a} />
    </>
  );
}
