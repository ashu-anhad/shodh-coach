"""Permission codes and seeded roles: the single source of truth, synced by `make seed`."""

# Permission codes (module guides refer to these by string).
COURSE_MANAGE = "course.manage"
COURSE_MANAGE_OWN = "course.manage_own"
BUNDLE_MANAGE = "bundle.manage"
SESSION_MANAGE = "session.manage"
SESSION_MANAGE_OWN = "session.manage_own"
LEAD_VIEW = "lead.view"
USER_VIEW = "user.view"
USER_MANAGE = "user.manage"
ENROLMENT_MANAGE = "enrolment.manage"
ORDER_VIEW = "order.view"
ORDER_MANAGE = "order.manage"
COUPON_MANAGE = "coupon.manage"
REPORT_VIEW = "report.view"
ROLE_MANAGE = "role.manage"
SETTINGS_MANAGE = "settings.manage"
AUDIT_VIEW = "audit.view"

PERMISSION_DESCRIPTIONS: dict[str, str] = {
    COURSE_MANAGE: "Create, edit and publish any course",
    COURSE_MANAGE_OWN: "Create and edit own courses",
    BUNDLE_MANAGE: "Manage bundles and learning paths",
    SESSION_MANAGE: "Manage all live sessions",
    SESSION_MANAGE_OWN: "Manage own live sessions",
    LEAD_VIEW: "View leads and enquiries",
    USER_VIEW: "View users",
    USER_MANAGE: "Edit, block and delete users; handle account requests",
    ENROLMENT_MANAGE: "Enrol, extend and revoke access",
    ORDER_VIEW: "View orders and payments",
    ORDER_MANAGE: "Refund and reconcile orders",
    COUPON_MANAGE: "Manage coupons",
    REPORT_VIEW: "View reports and exports",
    ROLE_MANAGE: "Grant and remove roles",
    SETTINGS_MANAGE: "Edit site, tax and integration settings",
    AUDIT_VIEW: "View the audit log",
}
ALL_PERMISSIONS: list[str] = list(PERMISSION_DESCRIPTIONS)

LEARNER = "learner"
INSTRUCTOR = "instructor"
CONTENT_MANAGER = "content_manager"
SUPPORT = "support"
FINANCE = "finance"
SUPER_ADMIN = "super_admin"

ROLE_NAMES: dict[str, str] = {
    LEARNER: "Learner",
    INSTRUCTOR: "Instructor",
    CONTENT_MANAGER: "Content manager",
    SUPPORT: "Support",
    FINANCE: "Finance",
    SUPER_ADMIN: "Super admin",
}

ROLE_PERMISSIONS: dict[str, list[str]] = {
    LEARNER: [],
    INSTRUCTOR: [COURSE_MANAGE_OWN, SESSION_MANAGE_OWN],
    CONTENT_MANAGER: [COURSE_MANAGE, BUNDLE_MANAGE, SESSION_MANAGE, LEAD_VIEW],
    SUPPORT: [USER_VIEW, ORDER_VIEW, ENROLMENT_MANAGE, LEAD_VIEW],
    FINANCE: [ORDER_VIEW, ORDER_MANAGE, COUPON_MANAGE, REPORT_VIEW],
    SUPER_ADMIN: ALL_PERMISSIONS,
}
