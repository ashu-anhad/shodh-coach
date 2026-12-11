"use client";

import { useMemo, useState } from "react";

import { NeedPermission } from "~/components/studio/NeedPermission";
import { PageHeader } from "~/components/layout/PageHeader";
import { PageTitle } from "~/components/layout/PageTitle";
import { Button } from "~/components/ui/Button";
import { Input, Select, Textarea } from "~/components/ui/fields";
import { FormSection } from "~/components/ui/FormParts";
import { formatDateTime } from "~/lib/format";
import { useAppState, useCurrentUser } from "~/lib/hooks";
import { errorMessage } from "~/lib/services/base";
import { postAnnouncement } from "~/lib/services/studio";
import { scopedCourses } from "~/lib/studio";
import { toast } from "~/lib/toast";
import { SectionHeading } from "~/components/ui/Section";

export default function AnnouncementsPage() {
  const { user } = useCurrentUser();
  const app = useAppState((s) => s);
  const [courseId, setCourseId] = useState("");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const courses = useMemo(() => scopedCourses(app, user).filter((c) => c.status === "published"), [app, user]);
  const ids = new Set(courses.map((c) => c.id));
  const past = app.announcements.filter((a) => ids.has(a.courseId));
  const learners = (id: string) => app.enrolments.filter((e) => e.courseId === id && e.status === "active").length;

  return (
    <NeedPermission any={["course.manage_own", "course.manage"]}>
      <PageTitle>Announcements</PageTitle>
      <PageHeader title="Announcements" description="Tell everyone enrolled in a course. They get a notification." />
      <form noValidate className="grid max-w-3xl gap-4" onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError("");
        try { await postAnnouncement({ courseId, title, body }); toast.success("Announcement sent"); setTitle(""); setBody(""); } catch (err) { setError(errorMessage(err)); } finally { setBusy(false); }
      }}>
        {error && <p role="alert" className="rounded-xl bg-danger-50 p-3 text-sm text-danger-800">{error}</p>}
        <FormSection icon="book" tone="teal" title="Who gets it">
        <Select label="Course" value={courseId} onChange={(e) => setCourseId(e.target.value)} placeholder="Choose a course" options={courses.map((c) => ({ value: c.id, label: c.title }))} hint={courseId ? `${learners(courseId)} learners will be notified.` : undefined} />
        </FormSection>
        <FormSection icon="mail" tone="marigold" title="The message">
        <Input label="Title" value={title} onChange={(e) => setTitle(e.target.value)} />
        <Textarea label="Message" rows={6} value={body} onChange={(e) => setBody(e.target.value)} />
        </FormSection>
        <div className="flex justify-end"><Button type="submit" loading={busy} disabled={!courseId}>Send announcement</Button></div>
      </form>
      <section aria-labelledby="past" className="mt-10"><SectionHeading id="past" icon="mail" tone="teal" title="Sent" className="mb-4" />
        {past.length === 0 ? <p className="text-muted">Nothing sent yet.</p> : <ul className="grid gap-2">{past.map((a) => <li key={a.id} className="rounded-2xl border border-neutral-200 bg-white p-4"><p className="font-medium">{a.title}</p><p className="text-sm text-muted">{app.courses.find((c) => c.id === a.courseId)?.title} · {formatDateTime(a.createdAt, "datetime", user?.timeZone)}</p><p className="mt-1">{a.body}</p></li>)}</ul>}</section>
    </NeedPermission>
  );
}
