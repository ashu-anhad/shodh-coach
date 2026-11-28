"use client";

import Link from "next/link";
import { useParams } from "next/navigation";

import { NotFoundPage, ForbiddenPage } from "~/components/layout/ErrorPages";
import { PageHeader } from "~/components/layout/PageHeader";
import { PageTitle } from "~/components/layout/PageTitle";
import { CourseForms } from "~/components/studio/CourseForms";
import { CurriculumEditor } from "~/components/studio/CurriculumEditor";
import { ReviewPanel } from "~/components/studio/ReviewPanel";
import { COURSE_STATUS } from "~/components/studio/status";
import { Badge } from "~/components/ui/Card";
import { Tabs } from "~/components/ui/Tabs";
import { useAppState, useCurrentUser } from "~/lib/hooks";
import { allLessons } from "~/lib/selectors";
import { canEditCourse } from "~/lib/studio";

export default function CourseEditorPage() {
  const { id } = useParams<{ id: string }>();
  const { user } = useCurrentUser();
  const course = useAppState((s) => s.courses.find((c) => c.id === id));
  const quizzes = useAppState((s) => s.quizzes);
  const assignments = useAppState((s) => s.assignments);
  if (!course) return <NotFoundPage />;
  if (!canEditCourse(user, course)) return <ForbiddenPage />;

  const lessons = allLessons(course);
  const assessments = (
    <div className="grid max-w-2xl gap-6">
      <section aria-labelledby="qz"><h2 id="qz" className="mb-2 text-lg font-semibold">Quizzes</h2>
        {lessons.filter((l) => l.type === "quiz").length === 0 ? <p className="text-muted">No quiz lessons yet. Add a lesson of type Quiz in the curriculum, then save it.</p> : (
          <ul className="grid gap-2">{lessons.filter((l) => l.type === "quiz").map((l) => { const q = quizzes.find((x) => x.id === l.quizId); return <li key={l.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-neutral-200 bg-white p-3"><span>{l.title} <span className="text-sm text-muted">{q ? `${q.questions.length} questions` : "save the curriculum to create it"}</span></span>{q && <Link className="underline" href={`/studio/courses/${course.id}/quiz/${q.id}`}>Edit quiz<span className="sr-only">: {l.title}</span></Link>}</li>; })}</ul>
        )}</section>
      <section aria-labelledby="as"><h2 id="as" className="mb-2 text-lg font-semibold">Assignments</h2>
        {lessons.filter((l) => l.type === "assignment").length === 0 ? <p className="text-muted">No assignment lessons yet.</p> : (
          <ul className="grid gap-2">{lessons.filter((l) => l.type === "assignment").map((l) => { const a = assignments.find((x) => x.id === l.assignmentId); return <li key={l.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-neutral-200 bg-white p-3"><span>{l.title} <span className="text-sm text-muted">{a ? `${a.rubric.length} criteria` : "save the curriculum to create it"}</span></span>{a && <Link className="underline" href={`/studio/courses/${course.id}/assignment/${a.id}`}>Edit assignment<span className="sr-only">: {l.title}</span></Link>}</li>; })}</ul>
        )}</section>
    </div>
  );

  return (
    <>
      <PageTitle>{`Edit ${course.title}`}</PageTitle>
      <nav aria-label="Breadcrumb" className="mb-3 text-sm text-muted"><Link href="/studio/courses" className="underline">Courses</Link></nav>
      <PageHeader title={course.title} description={<><Badge tone={COURSE_STATUS[course.status].tone}>{COURSE_STATUS[course.status].label}</Badge> <span className="ml-2">{lessons.length} lessons</span></>} />
      <Tabs label="Course editor" tabs={[
        { id: "details", label: "Details", content: <CourseForms.Details key={course.id} course={course} /> },
        { id: "curriculum", label: "Curriculum", content: <CurriculumEditor key={course.id} course={course} /> },
        { id: "assess", label: "Quizzes and assignments", content: assessments },
        { id: "pricing", label: "Pricing", content: <CourseForms.Pricing key={course.id} course={course} /> },
        { id: "seo", label: "Media and SEO", content: <CourseForms.Seo key={course.id} course={course} /> },
        { id: "review", label: "Review and publish", content: <ReviewPanel course={course} /> },
      ]} />
    </>
  );
}
