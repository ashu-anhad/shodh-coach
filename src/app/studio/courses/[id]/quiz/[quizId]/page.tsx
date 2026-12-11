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
import { Checkbox, Input, Select, Textarea } from "~/components/ui/fields";
import { downloadText } from "~/lib/calendar";
import { useAppState, useCurrentUser } from "~/lib/hooks";
import { errorMessage } from "~/lib/services/base";
import { saveQuiz } from "~/lib/services/studio";
import { canEditCourse, parseQuizCsv, quizToCsv } from "~/lib/studio";
import { toast } from "~/lib/toast";
import type { Quiz, QuizQuestion } from "~/lib/types";

const blank = (quizId: string, n: number): QuizQuestion => ({
  id: `${quizId}-q${n}-${Math.random().toString(36).slice(2, 5)}`, type: "single", text: "", explanation: "",
  options: [1, 2].map((i) => ({ id: `${quizId}-n${n}-o${i}-${Math.random().toString(36).slice(2, 5)}`, text: "" })), correct: [],
});

function Builder({ initial }: { initial: Quiz }) {
  const [quiz, setQuiz] = useState<Quiz>(structuredClone(initial));
  const [error, setError] = useState("");
  const [csvErrors, setCsvErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const setQ = (i: number, patch: Partial<QuizQuestion>) => setQuiz((z) => ({ ...z, questions: z.questions.map((q, j) => (j === i ? { ...q, ...patch } : q)) }));

  const importCsv = async (file: File, append: boolean) => {
    const { questions, errors } = parseQuizCsv(await file.text(), quiz.id + (append ? `-i${quiz.questions.length}` : ""));
    setCsvErrors(errors);
    if (errors.length === 0) { setQuiz((z) => ({ ...z, questions: append ? [...z.questions, ...questions] : questions })); toast.success(`${questions.length} questions imported`); }
  };

  return (
    <div className="grid max-w-3xl gap-5">
      {error && <p role="alert" className="rounded-md bg-danger-50 p-3 text-sm text-danger-800">{error}</p>}
      <Input label="Pass mark (%)" inputMode="numeric" value={String(quiz.passPct)} onChange={(e) => setQuiz({ ...quiz, passPct: Number(e.target.value) || 0 })} />

      <section aria-labelledby="csv" className="rounded-lg border border-neutral-200 bg-white p-4">
        <h2 id="csv" className="font-semibold">Import from CSV</h2>
        <p className="mt-1 text-sm text-muted">Columns: <code>question, options, correct, explanation</code>, and optionally <code>type</code>. Separate options with <code>|</code>. Give the correct answers as option numbers, such as <code>1</code> or <code>1|3</code>.</p>
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <label className="text-sm">Replace all questions<input type="file" accept=".csv,text/csv" className="mt-1 block min-h-tap" onChange={(e) => { const f = e.target.files?.[0]; if (f) void importCsv(f, false); e.target.value = ""; }} /></label>
          <label className="text-sm">Add to the existing questions<input type="file" accept=".csv,text/csv" className="mt-1 block min-h-tap" onChange={(e) => { const f = e.target.files?.[0]; if (f) void importCsv(f, true); e.target.value = ""; }} /></label>
          <Button size="sm" variant="secondary" onClick={() => downloadText("quiz.csv", quizToCsv(quiz), "text/csv")}>Download as CSV</Button>
        </div>
        {csvErrors.length > 0 && <ul role="alert" className="mt-2 list-disc pl-5 text-sm text-danger">{csvErrors.map((e) => <li key={e}>{e}</li>)}</ul>}
      </section>

      <ol className="grid gap-4">
        {quiz.questions.map((q, i) => (
          <li key={q.id} className="rounded-lg border border-neutral-200 bg-white p-4">
            <Textarea label={`Question ${i + 1}`} rows={2} value={q.text} onChange={(e) => setQ(i, { text: e.target.value })} />
            <div className="mt-2 grid gap-2 sm:max-w-xs"><Select label="Type" value={q.type} onChange={(e) => setQ(i, { type: e.target.value as QuizQuestion["type"], correct: [] })} options={[{ value: "single", label: "One correct answer" }, { value: "multi", label: "Several correct answers" }, { value: "true_false", label: "True or false" }]} /></div>
            <fieldset className="mt-3 grid gap-2"><legend className="mb-1 text-sm font-medium">Options (tick the correct ones)</legend>
              {q.options.map((o, j) => (
                <div key={o.id} className="flex items-end gap-2">
                  <Checkbox label={<span className="sr-only">Option {j + 1} is correct</span>} checked={q.correct.includes(o.id)} onChange={(e) => setQ(i, { correct: q.type === "multi" ? (e.target.checked ? [...q.correct, o.id] : q.correct.filter((x) => x !== o.id)) : e.target.checked ? [o.id] : [] })} />
                  <div className="flex-1"><Input label={`Option ${j + 1}`} hideLabel value={o.text} onChange={(e) => setQ(i, { options: q.options.map((x) => (x.id === o.id ? { ...x, text: e.target.value } : x)) })} /></div>
                  {q.options.length > 2 && q.type !== "true_false" && <Button size="sm" variant="ghost" onClick={() => setQ(i, { options: q.options.filter((x) => x.id !== o.id), correct: q.correct.filter((x) => x !== o.id) })}>Remove<span className="sr-only"> option {j + 1}</span></Button>}
                </div>
              ))}
              {q.type !== "true_false" && <Button size="sm" variant="secondary" className="self-start" onClick={() => setQ(i, { options: [...q.options, { id: `${q.id}-x${Math.random().toString(36).slice(2, 6)}`, text: "" }] })}>Add option</Button>}
            </fieldset>
            <Textarea label="Explanation shown after answering" rows={2} className="mt-2" value={q.explanation} onChange={(e) => setQ(i, { explanation: e.target.value })} />
            <Button size="sm" variant="ghost" className="mt-2" onClick={() => setQuiz({ ...quiz, questions: quiz.questions.filter((_, j) => j !== i) })}>Remove question {i + 1}</Button>
          </li>
        ))}
      </ol>
      <div className="flex gap-2">
        <Button variant="secondary" onClick={() => setQuiz({ ...quiz, questions: [...quiz.questions, blank(quiz.id, quiz.questions.length + 1)] })}>Add a question</Button>
        <Button loading={busy} onClick={async () => { setBusy(true); setError(""); try { await saveQuiz(quiz); toast.success("Quiz saved"); } catch (e) { setError(errorMessage(e)); } finally { setBusy(false); } }}>Save quiz</Button>
      </div>
    </div>
  );
}

export default function QuizBuilderPage() {
  const { id, quizId } = useParams<{ id: string; quizId: string }>();
  const { user } = useCurrentUser();
  const course = useAppState((s) => s.courses.find((c) => c.id === id));
  const base = useCoursesBase();
  const loaded = useStudioLoaded();
  const quiz = useAppState((s) => s.quizzes.find((q) => q.id === quizId && q.courseId === id));
  if (API_MODE && !loaded) return <p role="status" className="py-10 text-center text-muted">Loading…</p>;
  if (!course || !quiz) return <NotFoundPage />;
  if (!canEditCourse(user, course)) return <ForbiddenPage />;
  return (
    <>
      <PageTitle>{`Quiz: ${quiz.title}`}</PageTitle>
      <nav aria-label="Breadcrumb" className="mb-3 text-sm"><Link href={`${base}/${id}?step=curriculum`} className="text-muted underline hover:text-text">← Back to {course.title}: Curriculum</Link></nav>
      <PageHeader title={`Quiz: ${quiz.title}`} />
      <Builder key={quiz.id} initial={quiz} />
    </>
  );
}
