"use client";

import { useEffect } from "react";

import { loadAdminCommerce, loadGrading, loadStudio } from "~/lib/api/client";
import { API_MODE } from "~/lib/api/mode";
import { useCurrentUser } from "~/lib/hooks";
import { can } from "~/lib/permissions";

/**
 * API mode: loads the courses this user may edit (drafts and courses in review are not in the public catalogue), the
 * submissions they may grade, and for finance the recent orders, refunds and memberships.
 */
export function StudioData() {
  const { user } = useCurrentUser();
  const allowed = !!user && (can(user, "course.manage_own") || can(user, "course.manage"));
  const grades = !!user && can(user, "assignment.grade");
  const finance = !!user && can(user, "order.view");
  useEffect(() => {
    if (API_MODE && allowed) loadStudio().catch(() => {});
  }, [allowed]);
  useEffect(() => {
    if (API_MODE && grades) loadGrading().catch(() => {});
  }, [grades]);
  useEffect(() => {
    if (API_MODE && finance) loadAdminCommerce().catch(() => {});
  }, [finance]);
  return null;
}
