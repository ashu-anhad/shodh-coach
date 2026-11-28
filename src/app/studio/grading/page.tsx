"use client";

import { useMemo, useState } from "react";

import { NeedPermission } from "~/components/studio/NeedPermission";
import { PageHeader } from "~/components/layout/PageHeader";
import { PageTitle } from "~/components/layout/PageTitle";
import { Badge } from "~/components/ui/Card";
import { Button } from "~/components/ui/Button";
import { EmptyState } from "~/components/ui/EmptyState";
import { Modal } from "~/components/ui/Modal";
import { Select, Textarea } from "~/components/ui/fields";
import { Tabs } from "~/components/ui/Tabs";
import { downloadText } from "~/lib/calendar";
import { formatDateTime } from "~/lib/format";
import { useAppState, useCurrentUser } from "~/lib/hooks";
import { allLessons } from "~/lib/selectors";
import { errorMessage } from "~/lib/services/base";
import { gradeSubmission } from "~/lib/services/studio";
import { RUBRIC_MAX, rubricGrade, scopedCourses, toCsv } from "~/lib/studio";
import { toast } from "~/lib/toast";
import type { Submission } from "~/lib/types";

function GradeForm({ sub, onDone }: { sub: Submission; onDone: () => void }) {
  const assignment = useAppState((s) => s.assignments.find((a) => a.id === sub.assignmentId))!;
  const learner = useAppState((s) => s.users.find((u) => u.id === sub.userId)?.fullName ?? "Learner");
  const [scores, setScores] = useState<number[]>(assignment.rubric.map(() => -1));
  const [feedback, setFeedback] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const complete = scores.every((n) => n >= 0);

  const submit = async (outcome: "graded" | "revision") => {
    setBusy(true);
    setError("");
    try { await gradeSubmission(sub.id, { scores, feedback, outcome }); toast.success(outcome === "graded" ? "Grade saved" : "Revision requested"); onDone(); } catch (e) { setError(errorMessage(e)); setBusy(false); }
  };

  return (
    <div className="grid gap-3">
      <p className="text-sm text-muted">{learner} · submitted {formatDateTime(sub.submittedAt)}{sub.fileName && <> · file: {sub.fileName}</>}</p>
      <div className="max-h-48 overflow-y-auto rounded-md bg-neutral-50 p-3"><p className="whitespace-pre-line">{sub.text}</p></div>
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      <fieldset className="grid gap-2"><legend className="mb-1 font-medium">Rubric (0 to {RUBRIC_MAX} each)</legend>
        {assignment.rubric.map((r, i) => <Select key={r} label={r} value={scores[i] < 0 ? "" : String(scores[i])} placeholder="Score" onChange={(e) => setScores(scores.map((x, j) => (j === i ? Number(e.target.value) : x)))} options={Array.from({ length: RUBRIC_MAX + 1 }, (_, n) => ({ value: String(n), label: String(n) }))} />)}
      </fieldset>
      <p className="text-sm" role="status">Grade: <strong>{complete ? `${rubricGrade(scores)}/100` : "score every criterion"}</strong></p>
      <Textarea label="Feedback for the learner" rows={4} value={feedback} onChange={(e) => setFeedback(e.target.value)} />
      <div className="flex flex-wrap gap-2"><Button loading={busy} disabled={!complete} onClick={() => submit("graded")}>Save grade</Button><Button variant="secondary" loading={busy} disabled={!complete} onClick={() => submit("revision")}>Request a revision</Button></div>
    </div>
  );
}

function Gradebook() {
  const { user } = useCurrentUser();
  const app = useAppState((s) => s);
  const courses = useMemo(() => scopedCourses(app, user), [app, user]);
  const [courseId, setCourseId] = useState("");
  const course = courses.find((c) => c.id === courseId);
  const data = useMemo(() => {
    if (!course) return null;
    const lessons = allLessons(course);
    const assignments = app.assignments.filter((a) => a.courseId === course.id);
    const quizzes = app.quizzes.filter((q) => q.courseId === course.id);
    const learners = app.enrolments.filter((e) => e.courseId === course.id && e.status === "active").map((e) => app.users.find((u) => u.id === e.userId)).filter((u) => !!u);
    const rows = learners.map((u) => {
      const done = app.progress.filter((p) => p.userId === u.id && p.courseId === course.id && p.status === "completed").length;
      return {
        name: u.fullName, progress: lessons.length ? Math.round((done / lessons.length) * 100) : 0,
        quiz: quizzes.map((q) => { const best = app.quizAttempts.filter((a) => a.userId === u.id && a.quizId === q.id).reduce((m, a) => Math.max(m, a.scorePct), -1); return best < 0 ? "" : `${best}%`; }),
        asg: assignments.map((a) => { const s = app.submissions.find((x) => x.assignmentId === a.id && x.userId === u.id); return !s ? "" : s.status === "graded" ? `${s.grade}` : s.status; }),
      };
    });
    return { assignments, quizzes, rows };
  }, [course, app]);

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <Select label="Course" value={courseId} onChange={(e) => setCourseId(e.target.value)} placeholder="Choose a course" options={courses.map((c) => ({ value: c.id, label: c.title }))} />
        {data && <Button variant="secondary" onClick={() => downloadText(`gradebook-${course!.slug}.csv`, toCsv([["learner", "progress %", ...data.quizzes.map((q) => `Quiz: ${q.title}`), ...data.assignments.map((a) => `Assignment: ${a.title}`)], ...data.rows.map((r) => [r.name, r.progress, ...r.quiz, ...r.asg])]), "text/csv")}>Export CSV</Button>}
      </div>
      {!data ? <p className="text-muted">Choose a course to see its gradebook.</p> : data.rows.length === 0 ? <p className="text-muted">No learners are enrolled yet.</p> : (
        <div className="relative overflow-x-auto"><table className="w-full text-left text-sm"><caption className="sr-only">Gradebook for {course!.title}</caption>
          <thead><tr className="border-b border-neutral-300"><th scope="col" className="py-2 pr-2">Learner</th><th scope="col" className="px-2">Progress</th>{data.quizzes.map((q) => <th key={q.id} scope="col" className="px-2">Quiz: {q.title}</th>)}{data.assignments.map((a) => <th key={a.id} scope="col" className="px-2">Assignment: {a.title}</th>)}</tr></thead>
          <tbody>{data.rows.map((r) => <tr key={r.name} className="border-b border-neutral-100"><th scope="row" className="py-2 pr-2 font-normal">{r.name}</th><td className="px-2">{r.progress}%</td>{r.quiz.map((x, i) => <td key={i} className="px-2">{x || "-"}</td>)}{r.asg.map((x, i) => <td key={i} className="px-2">{x || "-"}</td>)}</tr>)}</tbody></table></div>
      )}
    </div>
  );
}

export default function GradingPage() {
  const { user } = useCurrentUser();
  const app = useAppState((s) => s);
  const [grading, setGrading] = useState<string | null>(null);
  const ids = useMemo(() => new Set(scopedCourses(app, user).map((c) => c.id)), [app, user]);
  const queue = useMemo(() => app.submissions.filter((s) => s.status === "submitted" && ids.has(s.courseId)).sort((a, b) => a.submittedAt.localeCompare(b.submittedAt)), [app.submissions, ids]);
  const sub = queue.find((s) => s.id === grading);
  const nameOf = (id: string) => app.users.find((u) => u.id === id)?.fullName ?? id;

  return (
    <NeedPermission any={["assignment.grade"]}>
      <PageTitle>Grading</PageTitle>
      <PageHeader title="Grading" description="Mark assignments with the rubric and keep a gradebook for each course." />
      <Tabs label="Grading" tabs={[
        { id: "queue", label: `Queue (${queue.length})`, content: queue.length === 0 ? <EmptyState title="Nothing to grade" description="New submissions show up here, oldest first." /> : (
          <ul className="grid gap-2">{queue.map((s) => { const a = app.assignments.find((x) => x.id === s.assignmentId); return (
            <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-neutral-200 bg-white p-3"><span><span className="font-medium">{a?.title}</span> <Badge>{app.courses.find((c) => c.id === s.courseId)?.title}</Badge><span className="block text-sm text-muted">{nameOf(s.userId)} · {formatDateTime(s.submittedAt)}</span></span><Button size="sm" onClick={() => setGrading(s.id)}>Grade<span className="sr-only"> {nameOf(s.userId)}</span></Button></li>
          ); })}</ul>
        ) },
        { id: "book", label: "Gradebook", content: <Gradebook /> },
      ]} />
      <Modal open={!!sub} onClose={() => setGrading(null)} title="Grade assignment">{sub && <GradeForm key={sub.id} sub={sub} onDone={() => setGrading(null)} />}</Modal>
    </NeedPermission>
  );
}
