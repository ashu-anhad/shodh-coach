"use client";

import { Suspense } from "react";

import { CourseEditor } from "~/components/studio/CourseEditor";

export default function CourseEditorPage() {
  return <Suspense fallback={null}><CourseEditor /></Suspense>;
}
