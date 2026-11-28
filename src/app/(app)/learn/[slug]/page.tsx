"use client";

import { useParams, useRouter } from "next/navigation";
import { useEffect } from "react";

import { NotFoundPage } from "~/components/layout/ErrorPages";
import { FullPageSpinner } from "~/components/layout/FullPageSpinner";
import { PageTitle } from "~/components/layout/PageTitle";
import { Button } from "~/components/ui/Button";
import { useAppState, useCurrentUser } from "~/lib/hooks";
import { activeEnrolment, courseBySlug, nextLesson } from "~/lib/selectors";

/** Opening a course goes straight to the next lesson to do. */
export default function LearnCoursePage() {
  const { slug } = useParams<{ slug: string }>();
  const router = useRouter();
  const { user } = useCurrentUser();
  const course = useAppState((s) => courseBySlug(s, slug));
  const enrolments = useAppState((s) => s.enrolments);
  const progress = useAppState((s) => s.progress);
  const owned = course ? activeEnrolment(enrolments, user?.id, course.id) : undefined;
  const target = course && owned ? nextLesson(progress, user?.id, course) : undefined;

  useEffect(() => {
    if (course && target) router.replace(`/learn/${course.slug}/${target.id}`);
  }, [course, target, router]);

  if (!course) return <NotFoundPage />;
  if (!owned) {
    return (
      <>
        <PageTitle>{course.title}</PageTitle>
        <div className="mx-auto max-w-lg rounded-lg border border-neutral-200 bg-white p-6 text-center">
          <h1 className="text-xl font-semibold">You don&apos;t have access to this course yet</h1>
          <p className="mt-2 text-muted">{course.title}</p>
          <Button className="mt-4" href={`/courses/${course.slug}`}>View the course</Button>
        </div>
      </>
    );
  }
  return <FullPageSpinner />;
}
