"use client";

import { Suspense } from "react";

import { PageHeader } from "~/components/layout/PageHeader";
import { PageTitle } from "~/components/layout/PageTitle";
import { CoursesScreen, NewCourseButton } from "~/components/studio/CoursesScreen";
import { NeedPermission } from "~/components/studio/NeedPermission";
import { useCurrentUser } from "~/lib/hooks";
import { can } from "~/lib/permissions";

export default function StudioCoursesPage() {
  const { user } = useCurrentUser();
  return (
    <NeedPermission any={["course.manage_own", "course.manage"]}>
      <PageTitle>Courses</PageTitle>
      <PageHeader title="Courses" description={user && can(user, "course.manage") ? "Every course on the platform, with what each one needs next." : "Your courses, with what each one needs next."} actions={<NewCourseButton />} />
      <Suspense fallback={null}><CoursesScreen /></Suspense>
    </NeedPermission>
  );
}
