"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";

import { NeedPermission } from "~/components/studio/NeedPermission";
import { COURSE_STATUS } from "~/components/studio/status";
import { PageHeader } from "~/components/layout/PageHeader";
import { PageTitle } from "~/components/layout/PageTitle";
import { Badge } from "~/components/ui/Card";
import { Button } from "~/components/ui/Button";
import { EmptyState } from "~/components/ui/EmptyState";
import { Modal } from "~/components/ui/Modal";
import { Input, Select } from "~/components/ui/fields";
import { formatPaise } from "~/lib/format";
import { useAppState, useCurrentUser } from "~/lib/hooks";
import { can } from "~/lib/permissions";
import { errorMessage } from "~/lib/services/base";
import { createCourse } from "~/lib/services/studio";
import { scopedCourses } from "~/lib/studio";
import { allLessons } from "~/lib/selectors";

export default function StudioCoursesPage() {
  const router = useRouter();
  const { user } = useCurrentUser();
  const app = useAppState((s) => s);
  const [status, setStatus] = useState("");
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [instructorId, setInstructorId] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const list = useMemo(() => scopedCourses(app, user).filter((c) => !status || c.status === status), [app, user, status]);
  const instructors = app.instructors.map((p) => ({ value: p.userId, label: app.users.find((u) => u.id === p.userId)?.fullName ?? p.userId }));

  return (
    <NeedPermission any={["course.manage_own", "course.manage"]}>
      <PageTitle>Courses</PageTitle>
      <PageHeader title="Courses" description={user && can(user, "course.manage") ? "All courses on the platform." : "Your courses."} actions={<Button onClick={() => setOpen(true)}>New course</Button>} />
      <div className="mb-4 max-w-xs"><Select label="Status" value={status} onChange={(e) => setStatus(e.target.value)} placeholder="All" options={Object.entries(COURSE_STATUS).map(([value, v]) => ({ value, label: v.label }))} /></div>
      {list.length === 0 ? <EmptyState title="No courses here" description="Create your first course. It stays a draft until you submit it for review." action={<Button onClick={() => setOpen(true)}>New course</Button>} /> : (
        <ul className="grid gap-3">
          {list.map((c) => (
            <li key={c.id} className="rounded-lg border border-neutral-200 bg-white p-4">
              <div className="flex flex-wrap items-center gap-2"><h2 className="font-display text-lg font-semibold"><Link className="hover:underline" href={`/studio/courses/${c.id}`}>{c.title}</Link></h2><Badge tone={COURSE_STATUS[c.status].tone}>{COURSE_STATUS[c.status].label}</Badge></div>
              <p className="mt-1 text-sm text-muted">{c.sections.length} sections · {allLessons(c).length} lessons · {c.pricePaise ? formatPaise(c.pricePaise) : "Free"} · {c.instructorIds.map((id) => app.users.find((u) => u.id === id)?.fullName).join(", ")}</p>
              {c.reviewNote && c.status === "draft" && <p className="mt-1 text-sm text-danger">Needs changes: {c.reviewNote}</p>}
            </li>
          ))}
        </ul>
      )}
      <Modal open={open} onClose={() => setOpen(false)} title="New course" description="You can change everything later. The course stays a draft until you submit it.">
        <form noValidate className="grid gap-3" onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError("");
          try { const c = await createCourse({ title, instructorId: instructorId || undefined }); router.push(`/studio/courses/${c.id}`); } catch (err) { setError(errorMessage(err)); setBusy(false); }
        }}>
          {error && <p role="alert" className="text-sm text-danger">{error}</p>}
          <Input label="Course title" value={title} onChange={(e) => setTitle(e.target.value)} />
          {user && can(user, "course.manage") && <Select label="Instructor" value={instructorId} onChange={(e) => setInstructorId(e.target.value)} placeholder="Me" options={instructors} />}
          <Button type="submit" loading={busy} className="self-start">Create draft</Button>
        </form>
      </Modal>
    </NeedPermission>
  );
}
