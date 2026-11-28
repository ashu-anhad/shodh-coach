"use client";

import { useEffect } from "react";

import { loadGrading, loadStudio } from "~/lib/api/client";
import { API_MODE } from "~/lib/api/mode";
import { useCurrentUser } from "~/lib/hooks";
import { can } from "~/lib/permissions";

/**
 * API mode: loads the courses this user may edit (drafts and courses in review are not in the public catalogue), and the
 * submissions they may grade.
 */
export function StudioData() {
  const { user } = useCurrentUser();
  const allowed = !!user && (can(user, "course.manage_own") || can(user, "course.manage"));
  const grades = !!user && can(user, "assignment.grade");
  useEffect(() => {
    if (API_MODE && allowed) loadStudio().catch(() => {});
  }, [allowed]);
  useEffect(() => {
    if (API_MODE && grades) loadGrading().catch(() => {});
  }, [grades]);
  return null;
}
