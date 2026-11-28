"use client";

import { useState } from "react";

import { COURSE_STATUS } from "~/components/studio/status";
import { Badge } from "~/components/ui/Card";
import { Button } from "~/components/ui/Button";
import { Textarea } from "~/components/ui/fields";
import { useAppState, useCurrentUser } from "~/lib/hooks";
import { can } from "~/lib/permissions";
import { errorMessage } from "~/lib/services/base";
import { type CourseAction, setCourseStatus } from "~/lib/services/studio";
import { canEditCourse, courseReadiness } from "~/lib/studio";
import { toast } from "~/lib/toast";
import type { Course } from "~/lib/types";

/** Readiness checklist, preview, and the review steps: submit, then approve or send back (FR-INS-09, 10). */
export function ReviewPanel({ course }: { course: Course }) {
  const app = useAppState((s) => s);
  const { user } = useCurrentUser();
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const ready = courseReadiness(app, course);
  const manage = !!user && can(user, "course.manage");
  const owner = canEditCourse(user, course);

  const run = async (action: CourseAction, ok: string) => {
    setBusy(true);
    setError("");
    try { await setCourseStatus(course.id, action, note); toast.success(ok); setNote(""); } catch (e) { setError(errorMessage(e)); } finally { setBusy(false); }
  };

  return (
    <div className="grid max-w-2xl gap-5">
      <div className="flex flex-wrap items-center gap-2"><h2 className="text-lg font-semibold">Status</h2><Badge tone={COURSE_STATUS[course.status].tone}>{COURSE_STATUS[course.status].label}</Badge></div>
      {course.reviewNote && course.status === "draft" && <p role="note" className="rounded-md bg-danger-50 p-3 text-sm text-danger-800"><strong>Sent back for changes:</strong> {course.reviewNote}</p>}
      {error && <p role="alert" className="rounded-md bg-danger-50 p-3 text-sm text-danger-800">{error}</p>}

      <section aria-labelledby="ready"><h3 id="ready" className="font-semibold">Before you submit</h3>
        {ready.ok ? <p className="mt-1 text-success" role="status">Everything required is in place.</p> : <ul className="mt-1 list-disc pl-5 text-sm">{ready.problems.map((p) => <li key={p}>{p}</li>)}</ul>}
      </section>

      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" onClick={() => window.open(`/courses/${course.slug}?preview=1`, "_blank", "noopener")}>Preview as a learner</Button>
        {owner && course.status === "draft" && <Button loading={busy} disabled={!ready.ok} onClick={() => run("submit", "Submitted for review")}>Submit for review</Button>}
        {course.status === "in_review" && !manage && <p className="self-center text-sm text-muted">Waiting for a content manager to review it.</p>}
      </div>

      {manage && (
        <section aria-labelledby="mgr" className="rounded-lg border border-neutral-200 bg-white p-4"><h3 id="mgr" className="font-semibold">Content manager</h3>
          {course.status === "in_review" && (
            <div className="mt-2 grid gap-2"><Textarea label="Note to the instructor (needed to send back)" rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
              <div className="flex gap-2"><Button loading={busy} onClick={() => run("approve", "Course published")}>Approve and publish</Button><Button variant="secondary" loading={busy} onClick={() => run("reject", "Sent back to the instructor")}>Send back</Button></div></div>
          )}
          <div className="mt-2 flex flex-wrap gap-2">
            {course.status === "published" && <Button variant="secondary" onClick={() => run("unpublish", "Course unpublished")}>Unpublish</Button>}
            {course.status !== "archived" && <Button variant="ghost" onClick={() => run("archive", "Course archived")}>Archive</Button>}
          </div>
          {course.status === "draft" && <p className="mt-2 text-sm text-muted">Waiting for the instructor to submit it.</p>}
        </section>
      )}
    </div>
  );
}
