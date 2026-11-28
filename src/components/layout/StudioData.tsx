"use client";

import { useEffect } from "react";

import { loadStudio } from "~/lib/api/client";
import { API_MODE } from "~/lib/api/mode";
import { useCurrentUser } from "~/lib/hooks";
import { can } from "~/lib/permissions";

/** API mode: loads the courses this user may edit (drafts and courses in review are not in the public catalogue). */
export function StudioData() {
  const { user } = useCurrentUser();
  const allowed = !!user && (can(user, "course.manage_own") || can(user, "course.manage"));
  useEffect(() => {
    if (API_MODE && allowed) loadStudio().catch(() => {});
  }, [allowed]);
  return null;
}
