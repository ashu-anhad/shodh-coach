"use client";

import { useEffect } from "react";

import { loadAdminCommerce, loadAdminData, loadGrading, loadMentorDesk, loadStaffDoubts, loadStudio, loadStudioLive } from "~/lib/api/client";
import { API_MODE } from "~/lib/api/mode";
import { useCurrentUser } from "~/lib/hooks";
import { can, isStaff } from "~/lib/permissions";

/**
 * API mode: loads the courses this user may edit (drafts and courses in review are not in the public catalogue), the
 * submissions they may grade, for finance the recent orders, refunds and memberships, the live sessions, mentoring bookings
 * and doubts this person works on, and for admin staff what the admin screens edit. The support desk loads its own pages.
 */
export function StudioData() {
  const { user } = useCurrentUser();
  const allowed = !!user && (can(user, "course.manage_own") || can(user, "course.manage"));
  const grades = !!user && can(user, "assignment.grade");
  const finance = !!user && can(user, "order.view");
  const live = !!user && (can(user, "session.manage_own") || can(user, "session.manage"));
  const mentor = !!user && can(user, "mentoring.manage_own");
  const doubts = !!user && (can(user, "doubt.answer") || can(user, "support.manage"));
  const admin = !!user && isStaff(user);
  useEffect(() => {
    if (API_MODE && allowed) loadStudio().catch(() => {});
  }, [allowed]);
  useEffect(() => {
    if (API_MODE && grades) loadGrading().catch(() => {});
  }, [grades]);
  useEffect(() => {
    if (API_MODE && finance) loadAdminCommerce().catch(() => {});
  }, [finance]);
  useEffect(() => {
    if (API_MODE && live) loadStudioLive().catch(() => {});
  }, [live]);
  useEffect(() => {
    if (API_MODE && mentor) loadMentorDesk().catch(() => {});
  }, [mentor]);
  useEffect(() => {
    if (API_MODE && doubts) loadStaffDoubts().catch(() => {});
  }, [doubts]);
  useEffect(() => {
    if (API_MODE && admin) loadAdminData().catch(() => {});
  }, [admin]);
  return null;
}
