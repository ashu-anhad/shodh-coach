"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useMemo, useState } from "react";

import { FilePicker } from "~/components/support/FilePicker";
import { PageHeader } from "~/components/layout/PageHeader";
import { PageTitle } from "~/components/layout/PageTitle";
import { Button } from "~/components/ui/Button";
import type { IconName } from "~/components/layout/Icon";
import { Input, Select, Textarea } from "~/components/ui/fields";
import { ChoiceCards, FormSection } from "~/components/ui/FormParts";
import { useAppState, useCurrentUser } from "~/lib/hooks";
import { allLessons, isEnrolmentLive } from "~/lib/selectors";
import { errorMessage } from "~/lib/services/base";
import { DOUBT_QUOTA, generalDoubtsThisMonth, planTier, postDoubt, type UploadedFile } from "~/lib/services/doubts";
import { toast } from "~/lib/toast";
import { useNow } from "~/lib/useNow";
import type { DoubtCategory } from "~/lib/types";

const CATEGORIES: { value: DoubtCategory; label: string; icon: IconName }[] = [
  { value: "course", label: "About a course", icon: "book" }, { value: "tools", label: "A tool (SPSS, NVivo, Zotero...)", icon: "settings" }, { value: "writing", label: "Writing and publishing", icon: "edit" }, { value: "career", label: "PhD journey and career", icon: "map" }, { value: "other", label: "Something else", icon: "help" },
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
      <form noValidate className="grid max-w-3xl gap-4" onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError("");
        try { const d = await postDoubt({ courseId: courseId || undefined, lessonId: lessonId || undefined, title, category: courseId ? "course" : category, text, files }); toast.success("Doubt posted"); router.push(`/doubts/${d.id}`); } catch (err) { setError(errorMessage(err)); setBusy(false); }
      }}>
        {error && <p role="alert" className="rounded-xl bg-danger-50 p-3 text-sm text-danger-800">{error}</p>}
        <FormSection icon="map" tone="teal" title="What it is about" hint="Pick a course you are enrolled in, or ask a general question">
        <div className="grid gap-4 sm:grid-cols-2">
        <Select label="Related course (optional)" value={courseId} onChange={(e) => { setCourseId(e.target.value); setLessonId(""); }} placeholder="None, a general question" options={owned.map((c) => ({ value: c.id, label: c.title }))} hint={courseId ? "Questions about a course you own are unlimited." : `General questions: ${used} of ${DOUBT_QUOTA[tier]} used this month.`} />
        {course && <Select label="Lesson (optional)" value={lessonId} onChange={(e) => setLessonId(e.target.value)} placeholder="Any lesson" options={lessons.map((l) => ({ value: l.id, label: l.title }))} />}
        </div>
        {!courseId && <ChoiceCards legend="Category" name="doubt-category" columns={3} compact value={category} onChange={setCategory} options={CATEGORIES} />}
        </FormSection>
        <FormSection icon="help" tone="marigold" title="Your question" hint="The more detail you give, the better the answer">
        <Input label={courseId ? "Title (optional)" : "Title"} value={title} onChange={(e) => setTitle(e.target.value)} />
        <Textarea label="Describe your doubt" rows={6} value={text} onChange={(e) => setText(e.target.value)} />
        </FormSection>
        <FormSection icon="file" tone="rose" title="Attachments" hint="Optional: a screenshot, a draft page or your data file">
        <FilePicker files={files} onChange={setFiles} />
        </FormSection>
        <div className="flex justify-end"><Button type="submit" size="lg" loading={busy}>Post doubt</Button></div>
      </form>
    </>
  );
}

export default function NewDoubtPage() {
  return <Suspense fallback={null}><NewDoubt /></Suspense>;
}
