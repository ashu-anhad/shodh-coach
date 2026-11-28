"use client";

import { useState } from "react";

import { Badge } from "~/components/ui/Card";
import { Button } from "~/components/ui/Button";
import { Textarea } from "~/components/ui/fields";
import { formatDateTime } from "~/lib/format";
import { errorMessage } from "~/lib/services/base";
import { submitAssignment } from "~/lib/services/learning";
import { toast } from "~/lib/toast";
import type { Assignment, Submission } from "~/lib/types";

/** Assignment brief, submission form and graded feedback (FR-ASM-04, 05). */
export function AssignmentPanel({ assignment, submission }: { assignment: Assignment; submission?: Submission }) {
  const [text, setText] = useState(submission?.text ?? "");
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(!submission);
  const graded = submission?.status === "graded";

  const submit = async () => {
    setBusy(true);
    setError("");
    try {
      await submitAssignment(assignment.id, { text, fileName: file?.name ?? submission?.fileName, fileSizeBytes: file?.size, file: file ?? undefined });
      toast.success("Assignment submitted");
      setEditing(false);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid gap-4">
      <section aria-labelledby="brief" className="rounded-lg border border-neutral-200 bg-white p-4">
        <h2 id="brief" className="font-semibold">The task</h2>
        <p className="mt-1">{assignment.brief}</p>
        <h3 className="mt-3 text-sm font-semibold">How it is marked</h3>
        <ul className="mt-1 list-disc pl-5 text-sm">{assignment.rubric.map((r) => <li key={r}>{r}</li>)}</ul>
      </section>

      {submission && !editing && (
        <section aria-labelledby="yours" className="rounded-lg border border-neutral-200 bg-white p-4">
          <div className="flex flex-wrap items-center gap-2"><h2 id="yours" className="font-semibold">Your submission</h2><Badge tone={graded ? "success" : submission.status === "revision" ? "warning" : "accent"}>{graded ? "Graded" : submission.status === "revision" ? "Revision requested" : "Waiting for feedback"}</Badge></div>
          <p className="mt-1 text-sm text-muted">Submitted {formatDateTime(submission.submittedAt)}{submission.fileName && <> · {submission.fileName}</>}</p>
          <p className="mt-2 whitespace-pre-line">{submission.text}</p>
          {(graded || submission.status === "revision") && (
            <div role="note" className="mt-4 rounded-md bg-accent-50 p-3">
              <p className="font-semibold">{graded ? `Grade: ${submission.grade}/100` : `Your instructor asks for a revision (draft grade ${submission.grade}/100)`}</p>
              <p className="mt-1">{submission.feedback}</p>
            </div>
          )}
          {!graded && <Button className="mt-3" variant={submission.status === "revision" ? "primary" : "secondary"} onClick={() => setEditing(true)}>{submission.status === "revision" ? "Revise and resubmit" : "Edit and resubmit"}</Button>}
        </section>
      )}

      {editing && (
        <form noValidate className="grid gap-3" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
          {error && <p role="alert" className="rounded-md bg-danger-50 p-3 text-sm text-danger-800">{error}</p>}
          <Textarea label="Your answer" rows={8} value={text} onChange={(e) => setText(e.target.value)} />
          <div>
            <label htmlFor="asg-file" className="block text-sm font-medium">Attach a file (optional, up to {assignment.maxMb} MB)</label>
            <input id="asg-file" type="file" className="mt-1 block min-h-tap" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          </div>
          <div className="flex gap-2">
            <Button type="submit" loading={busy}>{submission ? "Resubmit" : "Submit assignment"}</Button>
            {submission && <Button type="button" variant="ghost" onClick={() => setEditing(false)}>Cancel</Button>}
          </div>
        </form>
      )}
    </div>
  );
}
