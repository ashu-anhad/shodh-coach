"use client";

import Link from "next/link";
import { useParams, usePathname, useRouter, useSearchParams } from "next/navigation";
import { useMemo } from "react";

import { ForbiddenPage, NotFoundPage } from "~/components/layout/ErrorPages";
import { PageTitle } from "~/components/layout/PageTitle";
import { Badge } from "~/components/ui/Card";
import { useStudioLoaded } from "~/lib/api/client";
import { API_MODE } from "~/lib/api/mode";
import { useAppState, useCurrentUser } from "~/lib/hooks";
import { can } from "~/lib/permissions";
import { allLessons } from "~/lib/selectors";
import { canEditCourse, courseReadiness, type EditorStep } from "~/lib/studio";
import type { Course } from "~/lib/types";
import { CourseActions } from "./CourseActions";
import { CourseForms } from "./CourseForms";
import { CurriculumEditor } from "./CurriculumEditor";
import { useCoursesBase } from "./courseBase";
import { DirtyProvider, useDirtyState } from "./EditorParts";
import { COURSE_STATUS } from "./status";
import type { IconName } from "~/components/layout/Icon";
import { SectionHeading, type SectionTone } from "~/components/ui/Section";

const STEPS: { id: EditorStep; label: string; help: string; icon: IconName; tone: SectionTone }[] = [
  { id: "basics", label: "Basics", help: "Title, description, stage and instructors", icon: "edit", tone: "teal" },
  { id: "curriculum", label: "Curriculum", help: "Sections, lessons, quizzes and assignments", icon: "book", tone: "marigold" },
  { id: "pricing", label: "Pricing", help: "Price, sale and access", icon: "tag", tone: "rose" },
  { id: "page", label: "Course page", help: "Cover, web address and search", icon: "search", tone: "teal" },
];
const isStep = (s: string | null): s is EditorStep => STEPS.some((x) => x.id === s);

/** The course editor, shared by Admin and Studio: one page, four steps, the publishing checklist always in view. */
export function CourseEditor() {
  const { id } = useParams<{ id: string }>();
  const { user } = useCurrentUser();
  const course = useAppState((s) => s.courses.find((c) => c.id === id));
  const loaded = useStudioLoaded();
  // API mode: the public catalogue has no drafts and no lesson text, so the forms must not start from it (a save would
  // then blank the text). Wait for the studio copy of the course.
  if (API_MODE && !loaded) return <p role="status" className="py-10 text-center text-muted">Loading the course…</p>;
  if (!course) return <NotFoundPage />;
  if (!canEditCourse(user, course)) return <ForbiddenPage />;
  return <DirtyProvider><Editor course={course} /></DirtyProvider>;
}

function Editor({ course }: { course: Course }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const base = useCoursesBase();
  const { user } = useCurrentUser();
  const quizzes = useAppState((s) => s.quizzes);
  const dirty = useDirtyState();
  const ready = useMemo(() => courseReadiness({ quizzes }, course), [quizzes, course]);
  const raw = params.get("step");
  const step: EditorStep = isStep(raw) ? raw : "basics";
  const current = STEPS.find((s) => s.id === step) ?? STEPS[0];
  const isNew = params.get("new") === "1";
  const manage = !!user && can(user, "course.manage");
  const status = COURSE_STATUS[course.status];
  const lessons = allLessons(course);
  const todo = (s: EditorStep) => ready.items.filter((i) => i.step === s).length;

  const go = (s: EditorStep) => {
    router.replace(`${pathname}?step=${s}`, { scroll: false });
    document.getElementById("editor-step")?.focus({ preventScroll: true });
    document.getElementById("editor-step")?.scrollIntoView({ block: "start", behavior: "smooth" });
  };

  /** What the course is waiting for, in one sentence, next to the status. */
  const next = course.status === "draft"
    ? (ready.ok ? (manage ? "Everything is in place. Publish when you are ready." : "Everything is in place. Submit it for review.") : `${ready.items.length} ${ready.items.length === 1 ? "thing" : "things"} to finish before ${manage ? "publishing" : "submitting"}.`)
    : course.status === "in_review" ? (manage ? "Check it, then approve or send it back." : "A content manager will review it. You can take it back to make changes.")
      : status.help;

  return (
    <>
      <PageTitle>{`Edit ${course.title}`}</PageTitle>
      <nav aria-label="Breadcrumb" className="mb-3 text-sm"><Link href={base} className="text-muted underline hover:text-text">← All courses</Link></nav>

      <header className="mb-5 flex flex-col gap-3 rounded-lg border border-neutral-200 bg-white p-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2"><h1 className="font-display text-2xl font-semibold">{course.title}</h1><Badge tone={status.tone}>{status.label}</Badge></div>
          <p className="mt-1 text-sm text-muted">{next}</p>
        </div>
        <CourseActions course={course} onGoToStep={go} previewButton />
      </header>

      {isNew && <p role="status" className="mb-4 rounded-md bg-accent-50 p-3 text-sm text-accent-800"><strong>Your draft is ready.</strong> Work through the steps on the left in any order. The checklist shows what is still needed before it can go live.</p>}
      {course.status === "draft" && course.reviewNote && <p role="note" className="mb-4 rounded-md bg-danger-50 p-3 text-sm text-danger-800"><strong>Sent back for changes:</strong> {course.reviewNote}</p>}
      {(course.status === "published" || course.status === "unlisted") && <p role="note" className="mb-4 rounded-md bg-warning-50 p-3 text-sm text-warning-800">This course is {status.label.toLowerCase()}. Changes you save appear to learners straight away.</p>}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[15rem_minmax(0,1fr)]">
        <aside className="grid min-w-0 content-start gap-4 lg:sticky lg:top-4 lg:self-start">
          <nav aria-label="Editor steps">
            <ol className="grid grid-cols-2 gap-1 lg:grid-cols-1">
              {STEPS.map((s, i) => {
                const n = todo(s.id);
                const active = s.id === step;
                return (
                  <li key={s.id} className="min-w-0">
                    <button type="button" onClick={() => go(s.id)} aria-current={active ? "step" : undefined}
                      className={`flex min-h-tap w-full items-center gap-3 rounded-md px-3 py-2 text-left ${active ? "bg-accent text-accent-fg" : "hover:bg-neutral-100"}`}>
                      <span aria-hidden="true" className={`flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-bold ${active ? "bg-white text-accent-800" : n ? "bg-warning-50 text-warning-800" : "bg-success-50 text-success-800"}`}>{n ? i + 1 : "✓"}</span>
                      <span className="min-w-0"><span className="block font-medium">{s.label}</span>
                        <span className={`hidden text-xs lg:block ${active ? "opacity-90" : "text-muted"}`}>{dirty[s.id] ? "Unsaved changes" : n ? `${n} to finish` : "Complete"}</span></span>
                      <span className="sr-only">{dirty[s.id] ? ", unsaved changes" : n ? `, ${n} to finish` : ", complete"}</span>
                      {dirty[s.id] && <span aria-hidden="true" className="ml-auto size-2 rounded-full bg-warning-800 lg:hidden" />}
                    </button>
                  </li>
                );
              })}
            </ol>
          </nav>

          {(course.status === "draft" || course.status === "in_review") && (
            <section aria-labelledby="checklist" className="hidden rounded-lg border border-neutral-200 bg-white p-3 lg:block">
              <h2 id="checklist" className="font-semibold">{ready.ok ? "Ready to go live" : "Before it can go live"}</h2>
              {ready.ok ? <p className="mt-1 text-sm text-success-800">✓ Everything required is in place.</p> : (
                <ul className="mt-2 grid gap-1">
                  {ready.items.map((i) => <li key={i.text}><button type="button" onClick={() => go(i.step)} className="min-h-tap w-full rounded-md px-2 py-1 text-left text-sm hover:bg-neutral-100">○ {i.text}</button></li>)}
                </ul>
              )}
            </section>
          )}
          <p className="hidden text-xs text-muted lg:block">{lessons.length} lessons · {course.sections.length} sections</p>
        </aside>

        <section id="editor-step" tabIndex={-1} aria-labelledby="step-title" className="min-w-0 scroll-mt-4 outline-none">
          <SectionHeading id="step-title" icon={current.icon} tone={current.tone} title={current.label} description={current.help} />
          <div className="mb-4" />
          {ready.items.some((i) => i.step === step) && (course.status === "draft" || course.status === "in_review") && (
            <ul className="mb-4 grid gap-1 rounded-md bg-warning-50 p-3 text-sm text-warning-800 lg:hidden">{ready.items.filter((i) => i.step === step).map((i) => <li key={i.text}>○ {i.text}</li>)}</ul>
          )}
          {/* Every step stays mounted, so switching steps never loses what was typed. */}
          <div hidden={step !== "basics"}><CourseForms.Details key={course.id} course={course} /></div>
          <div hidden={step !== "curriculum"}><CurriculumEditor key={course.id} course={course} /></div>
          <div hidden={step !== "pricing"}><CourseForms.Pricing key={course.id} course={course} /></div>
          <div hidden={step !== "page"}><CourseForms.Seo key={course.id} course={course} /></div>
        </section>
      </div>
    </>
  );
}
