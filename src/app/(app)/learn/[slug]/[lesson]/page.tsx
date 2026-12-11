"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useMemo, useRef, useState } from "react";

import { Icon } from "~/components/layout/Icon";
import { NotFoundPage } from "~/components/layout/ErrorPages";
import { PageTitle } from "~/components/layout/PageTitle";
import { AssignmentPanel } from "~/components/learning/AssignmentPanel";
import { CurriculumSidebar } from "~/components/learning/CurriculumSidebar";
import { DoubtThread } from "~/components/learning/DoubtThread";
import { VideoPlayer } from "~/components/learning/VideoPlayer";
import { QuizPlayer } from "~/components/learning/QuizPlayer";
import { ReviewBox } from "~/components/learning/ReviewBox";
import { Button } from "~/components/ui/Button";
import { Drawer } from "~/components/ui/Modal";
import { Tabs } from "~/components/ui/Tabs";
import { API_MODE } from "~/lib/api/mode";
import { downloadText } from "~/lib/calendar";
import { formatDateTime } from "~/lib/format";
import { useAppState, useCurrentUser } from "~/lib/hooks";
import { lessonLock } from "~/lib/learning";
import { activeEnrolment, allLessons, courseBySlug, courseProgressPct } from "~/lib/selectors";
import { downloadResource } from "~/lib/services/resources";
import { saveProgress, setLessonComplete } from "~/lib/services/learning";
import { toast } from "~/lib/toast";
import { useNow } from "~/lib/useNow";

export default function LessonPage() {
  const { slug, lesson: lessonId } = useParams<{ slug: string; lesson: string }>();
  const { user } = useCurrentUser();
  const now = useNow(60_000);
  const course = useAppState((s) => courseBySlug(s, slug));
  const enrolments = useAppState((s) => s.enrolments);
  const progress = useAppState((s) => s.progress);
  const quizzes = useAppState((s) => s.quizzes);
  const attempts = useAppState((s) => s.quizAttempts);
  const assignments = useAppState((s) => s.assignments);
  const submissions = useAppState((s) => s.submissions);
  const doubts = useAppState((s) => s.doubts);
  const resources = useAppState((s) => s.resources);
  const sessions = useAppState((s) => s.sessions);
  const reviews = useAppState((s) => s.reviews);
  const announcements = useAppState((s) => s.announcements);
  const users = useAppState((s) => s.users);
  const [outline, setOutline] = useState(false);
  const lastSaved = useRef(0);

  const lessons = useMemo(() => (course ? allLessons(course) : []), [course]);
  const enrolment = course ? activeEnrolment(enrolments, user?.id, course.id) : undefined;
  const completed = useMemo(
    () => new Set(progress.filter((p) => p.userId === user?.id && p.status === "completed").map((p) => p.lessonId)),
    [progress, user],
  );
  const locks = useMemo(() => {
    const set = new Set<string>();
    if (course && enrolment && now !== null) for (const l of lessons) if (lessonLock(course, l, enrolment, completed, now).locked) set.add(l.id);
    return set;
  }, [course, enrolment, lessons, completed, now]);

  if (!course) return <NotFoundPage />;
  const lesson = lessons.find((l) => l.id === lessonId);
  if (!lesson) return <NotFoundPage />;
  if (!enrolment) {
    return (
      <div className="mx-auto max-w-lg rounded-lg border border-neutral-200 bg-white p-6 text-center">
        <PageTitle>{course.title}</PageTitle>
        <h1 className="text-xl font-semibold">You don&apos;t have access to this course</h1>
        <Button className="mt-4" href={`/courses/${course.slug}`}>View the course</Button>
      </div>
    );
  }

  const index = lessons.indexOf(lesson);
  const prev = lessons[index - 1];
  const next = lessons[index + 1];
  const lock = now === null ? { locked: false as const } : lessonLock(course, lesson, enrolment, completed, now);
  const isDone = completed.has(lesson.id);
  const pct = courseProgressPct(progress, user?.id, course);
  const saved = progress.find((p) => p.userId === user?.id && p.lessonId === lesson.id);
  const courseResources = resources.filter((r) => r.courseId === course.id || lesson.resourceIds?.includes(r.id));
  const courseSessions = sessions.filter((s) => s.courseId === course.id && s.status !== "cancelled");
  const myDoubts = doubts.filter((d) => d.userId === user?.id && d.lessonId === lesson.id);
  const myReview = reviews.find((r) => r.courseId === course.id && r.userId === user?.id);
  const notices = announcements.filter((a) => a.courseId === course.id);
  const quiz = quizzes.find((q) => q.id === lesson.quizId);
  const assignment = assignments.find((a) => a.id === lesson.assignmentId);

  const onVideoProgress = (pos: number) => {
    if (pos - lastSaved.current < 10 && pos < lesson.durationMin * 60 * 0.9) return;
    lastSaved.current = pos;
    void saveProgress(lesson.id, pos).then((done) => { if (done) toast.success("Lesson complete"); });
  };
  // Watching to the end always completes the lesson, even if the stored length is a little longer than the video.
  const onVideoEnded = () => {
    if (isDone) return;
    lastSaved.current = lesson.durationMin * 60;
    void saveProgress(lesson.id, lesson.durationMin * 60).then((done) => { if (done) toast.success("Lesson complete"); });
  };

  const body = (() => {
    if (lock.locked) {
      return (
        <div role="status" className="rounded-lg border border-neutral-200 bg-white p-6 text-center">
          <Icon name="lock" className="mx-auto size-8 text-muted" />
          <h2 className="mt-2 text-lg font-semibold">This lesson is locked</h2>
          <p className="mt-1 text-muted">
            {lock.reason === "drip" ? `It opens on ${formatDateTime(lock.unlocksAt, "date")}.` : `Complete “${lock.blockedBy.title}” first.`}
          </p>
          {lock.reason === "previous" && <Button className="mt-3" href={`/learn/${course.slug}/${lock.blockedBy.id}`}>Go to that lesson</Button>}
        </div>
      );
    }
    switch (lesson.type) {
      case "video":
        return <VideoPlayer key={lesson.id} demoId={lesson.youtubeId} source={{ kind: "lesson", id: lesson.id }} title={lesson.title} durationSec={lesson.durationMin * 60} hue={course.hue} startSec={isDone ? 0 : (saved?.positionSec ?? 0)} onProgress={onVideoProgress} onEnded={onVideoEnded} />;
      case "quiz":
        return quiz ? <QuizPlayer key={quiz.id} quiz={quiz} attempts={attempts.filter((a) => a.quizId === quiz.id && a.userId === user?.id)} /> : <p>This quiz is not available.</p>;
      case "assignment":
        return assignment ? <AssignmentPanel key={assignment.id} assignment={assignment} submission={submissions.find((s) => s.assignmentId === assignment.id && s.userId === user?.id)} /> : <p>This assignment is not available.</p>;
      case "text":
        return <article className="rounded-lg border border-neutral-200 bg-white p-5"><p className="max-w-prose">{lesson.body}</p></article>;
      case "pdf":
        return (
          <div className="rounded-lg border border-neutral-200 bg-white p-5">
            <div aria-hidden="true" className="flex aspect-[4/3] items-center justify-center rounded bg-neutral-100 text-muted">PDF preview ({lesson.title})</div>
            {API_MODE ? (lesson.fileName ? <a className="mt-3 inline-flex min-h-tap items-center gap-2 rounded-md border border-neutral-300 bg-white px-4 font-medium hover:bg-neutral-50" href={`/api/learn/lessons/${lesson.id}/file`} download><Icon name="download" className="size-4" /> Download {lesson.fileName}</a> : <p className="mt-3 text-muted">The PDF has not been uploaded yet.</p>) : <Button className="mt-3" variant="secondary" onClick={() => downloadText(`${lesson.id}.txt`, `${lesson.title}\n\n(Prototype placeholder for the PDF.)`)}><Icon name="download" className="size-4" /> Download PDF</Button>}
          </div>
        );
      case "file":
        return (
          <div className="rounded-lg border border-neutral-200 bg-white p-5">
            <p>Download the file for this lesson and use it as you follow the course.</p>
            {API_MODE ? (lesson.fileName ? <a className="mt-3 inline-flex min-h-tap items-center gap-2 rounded-md border border-neutral-300 bg-white px-4 font-medium hover:bg-neutral-50" href={`/api/learn/lessons/${lesson.id}/file`} download><Icon name="download" className="size-4" /> Download {lesson.fileName}</a> : <p className="mt-3 text-muted">The file has not been uploaded yet.</p>) : <Button className="mt-3" variant="secondary" onClick={() => downloadText(`${lesson.id}.txt`, `${lesson.title}\n\n(Prototype placeholder file.)`)}><Icon name="download" className="size-4" /> Download file</Button>}
          </div>
        );
      case "live":
        return (
          <div className="rounded-lg border border-neutral-200 bg-white p-5">
            <p>This is a live class. Join it at the scheduled time, or watch the recording afterwards.</p>
            {courseSessions.length > 0 ? <ul className="mt-2 list-disc pl-5">{courseSessions.map((s) => <li key={s.id}><Link className="underline" href={`/live/${s.slug}`}>{s.title}</Link>, {formatDateTime(s.startsAt)} IST</li>)}</ul> : <p className="mt-2 text-muted">The next date is announced in your email and notifications.</p>}
          </div>
        );
      default:
        return lesson.url ? <a className="underline" href={lesson.url} target="_blank" rel="noreferrer">Open the link</a> : <p>No content.</p>;
    }
  })();

  const manual = !["video", "quiz", "assignment"].includes(lesson.type);

  return (
    <>
      <PageTitle>{lesson.title}</PageTitle>
      <nav aria-label="Breadcrumb" className="mb-2 flex flex-wrap items-center gap-2 text-sm text-muted">
        <Link href="/dashboard" className="underline">My Learning</Link> / <Link href={`/courses/${course.slug}`} className="underline">{course.title}</Link>
      </nav>
      <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
        <div className="min-w-0">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <h1 className="text-2xl font-semibold">{lesson.title}</h1>
            <Button variant="secondary" className="lg:hidden" onClick={() => setOutline(true)}>Course content</Button>
          </div>
          <p className="mt-1 text-sm text-muted">Lesson {index + 1} of {lessons.length} · {pct}% of the course complete{isDone && " · this lesson is complete"}</p>

          <div className="mt-4">{body}</div>

          {!lock.locked && manual && (
            <Button className="mt-4" variant={isDone ? "secondary" : "primary"} onClick={() => void setLessonComplete(lesson.id, !isDone)}>{isDone ? "Mark as not complete" : "Mark as complete"}</Button>
          )}
          {enrolment.completedAt && (
            <p role="status" className="mt-4 rounded-md bg-success-50 p-3 text-success-800">You completed this course. <Link className="font-medium underline" href="/certificates">View your certificate</Link>.</p>
          )}

          <div className="mt-6 flex justify-between gap-2">
            {prev ? <Button variant="secondary" href={`/learn/${course.slug}/${prev.id}`}>Previous<span className="sr-only">: {prev.title}</span></Button> : <span />}
            {next && <Button href={`/learn/${course.slug}/${next.id}`}>Next<span className="sr-only">: {next.title}</span></Button>}
          </div>

          {!lock.locked && (
            <Tabs className="mt-8" label="Lesson extras" tabs={[
              { id: "doubts", label: `Doubts${myDoubts.length ? ` (${myDoubts.length})` : ""}`, content: <DoubtThread courseId={course.id} lessonId={lesson.id} doubts={myDoubts} /> },
              { id: "resources", label: "Resources", content: courseResources.length === 0 ? <p className="text-muted">No downloads for this lesson.</p> : (
                <ul className="grid gap-2">{courseResources.map((r) => (
                  <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-neutral-200 bg-white p-3"><span>{r.title} <span className="text-sm text-muted">({r.format}, {r.sizeKb} KB)</span></span>
                    <Button size="sm" variant="secondary" onClick={async () => { const f = await downloadResource(r); downloadText(f.filename, f.text); toast.success("Download started"); }}>Download<span className="sr-only">: {r.title}</span></Button></li>
                ))}</ul>
              ) },
              { id: "news", label: `Announcements${notices.length ? ` (${notices.length})` : ""}`, content: notices.length === 0 ? <p className="text-muted">No announcements from the instructor.</p> : (
                <ul className="grid gap-3">{notices.map((a) => <li key={a.id} className="rounded-md border border-neutral-200 bg-white p-3"><p className="font-medium">{a.title}</p><p className="text-sm text-muted">{users.find((u) => u.id === a.authorId)?.fullName} · {formatDateTime(a.createdAt, "date")}</p><p className="mt-1">{a.body}</p></li>)}</ul>
              ) },
              { id: "review", label: myReview ? "Your review" : "Review this course", content: <ReviewBox key={myReview?.id ?? "new"} courseId={course.id} existing={myReview} /> },
            ]} />
          )}
        </div>

        <aside className="hidden lg:block" aria-label="Course outline">
          <div className="sticky top-20 max-h-[calc(100dvh-6rem)] overflow-y-auto rounded-lg border border-neutral-200 bg-white p-3">
            <h2 className="mb-2 font-semibold">Course content</h2>
            <CurriculumSidebar course={course} currentId={lesson.id} completed={completed} locked={locks} />
          </div>
        </aside>
      </div>

      <Drawer open={outline} onClose={() => setOutline(false)} title="Course content">
        <CurriculumSidebar course={course} currentId={lesson.id} completed={completed} locked={locks} onNavigate={() => setOutline(false)} />
      </Drawer>
    </>
  );
}
