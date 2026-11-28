import type { Role } from "~/lib/types";

// Mirrors the role table in the BRD (section 7). The real API will enforce the same codes.
export const ROLE_PERMISSIONS: Record<Role, string[]> = {
  learner: [],
  ta: ["doubt.answer", "assignment.grade"],
  mentor: ["mentoring.manage_own"],
  instructor: ["course.manage_own", "session.manage_own", "doubt.answer", "assignment.grade", "mentoring.manage_own"],
  content_manager: ["course.manage", "bundle.manage", "session.manage", "lead.view", "content.manage"],
  support: ["user.view", "order.view", "enrolment.manage", "lead.view", "support.manage"],
  finance: ["order.view", "order.manage", "coupon.manage", "report.view"],
  super_admin: [
    "course.manage", "bundle.manage", "session.manage", "lead.view", "content.manage", "user.view", "user.manage",
    "enrolment.manage", "order.view", "order.manage", "coupon.manage", "report.view", "role.manage",
    "settings.manage", "audit.view", "support.manage", "doubt.answer", "assignment.grade",
  ],
};
