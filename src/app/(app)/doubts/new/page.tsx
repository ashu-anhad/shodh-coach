"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useMemo, useState } from "react";

import { FilePicker } from "~/components/support/FilePicker";
import { PageHeader } from "~/components/layout/PageHeader";
import { PageTitle } from "~/components/layout/PageTitle";
import { Button } from "~/components/ui/Button";
import { Input, Select, Textarea } from "~/components/ui/fields";
import { useAppState, useCurrentUser } from "~/lib/hooks";
import { allLessons, isEnrolmentLive } from "~/lib/selectors";
import { errorMessage } from "~/lib/services/base";
import { DOUBT_QUOTA, generalDoubtsThisMonth, planTier, postDoubt, type UploadedFile } from "~/lib/services/doubts";
import { toast } from "~/lib/toast";
import { useNow } from "~/lib/useNow";
import type { DoubtCategory } from "~/lib/types";

const CATEGORIES: { value: DoubtCategory; label: string }[] = [
  { value: "course", label: "About a course" }, { value: "tools", label: "A tool (SPSS, NVivo, Zotero...)" }, { value: "writing", label: "Writing and publishing" }, { value: "career", label: "PhD journey and career" }, { value: "other", label: "Something else" },
];

function NewDoubt() {
  const router = useRouter();
  const params = useSearchParams();
  const { user } = useCurrentUser();
  const app = useAppState((s) => s);
  const now = useNow(60_000);
  const [courseId, setCourseId] = useState(params.get("course") ?? "");
  const [lessonId, setLessonId] = useState(params.get("lesson") ?? "");
  const [category, setCategory] = useState<DoubtCategory>("course");
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  const [files, setFiles] = useState<UploadedFile[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const owned = useMemo(() => app.courses.filter((c) => app.enrolments.some((e) => e.userId === user?.id && e.courseId === c.id && isEnrolmentLive(e, new Date(now ?? 0)))), [app, user, now]);
  const course = owned.find((c) => c.id === courseId);
  const lessons = course ? allLessons(course) : [];
  const when = new Date(now ?? 0);
  const tier = planTier(app, user?.id, when);
  const used = user ? generalDoubtsThisMonth(app, user.id, when) : 0;

  return (
    <>
      <PageTitle>Ask a doubt</PageTitle>
      <PageHeader title="Ask a doubt" description="An instructor or teaching assistant replies." />
      <form noValidate className="grid max-w-2xl gap-4" onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError("");
        try { const d = await postDoubt({ courseId: courseId || undefined, lessonId: lessonId || undefined, title, category: courseId ? "course" : category, text, files }); toast.success("Doubt posted"); router.push(`/doubts/${d.id}`); } catch (err) { setError(errorMessage(err)); setBusy(false); }
      }}>
        {error && <p role="alert" className="rounded-md bg-danger-50 p-3 text-sm text-danger-800">{error}</p>}
        <Select label="Related course (optional)" value={courseId} onChange={(e) => { setCourseId(e.target.value); setLessonId(""); }} placeholder="None, a general question" options={owned.map((c) => ({ value: c.id, label: c.title }))} hint={courseId ? "Questions about a course you own are unlimited." : `General questions: ${used} of ${DOUBT_QUOTA[tier]} used this month.`} />
        {course && <Select label="Lesson (optional)" value={lessonId} onChange={(e) => setLessonId(e.target.value)} placeholder="Any lesson" options={lessons.map((l) => ({ value: l.id, label: l.title }))} />}
        {!courseId && <Select label="Category" value={category} onChange={(e) => setCategory(e.target.value as DoubtCategory)} options={CATEGORIES} />}
        <Input label={courseId ? "Title (optional)" : "Title"} value={title} onChange={(e) => setTitle(e.target.value)} />
        <Textarea label="Describe your doubt" rows={6} value={text} onChange={(e) => setText(e.target.value)} />
        <FilePicker files={files} onChange={setFiles} />
        <Button type="submit" size="lg" loading={busy} className="self-start">Post doubt</Button>
      </form>
    </>
  );
}

export default function NewDoubtPage() {
  return <Suspense fallback={null}><NewDoubt /></Suspense>;
}
