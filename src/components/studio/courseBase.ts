"use client";

import { usePathname } from "next/navigation";

/** The course screens live in both Admin and Studio; links stay in the area the person is working in. */
export function useCoursesBase(): "/admin/courses" | "/studio/courses" {
  return usePathname()?.startsWith("/admin") ? "/admin/courses" : "/studio/courses";
}
