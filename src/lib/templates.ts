import type { Channel, NotificationTemplate } from "./types";

/**
 * Every message the platform sends, by key: what it is called, which variables it fills in, and its default text. Admins
 * edit the text under Admin, Notifications; the server sends the saved version, or this default when none is saved.
 * `{{site}}` and `{{name}}` (the recipient's name) are filled in for every message.
 */
export interface TemplateSpec {
  name: string;
  channels: Channel[];
  vars: string[];
  subject: string;
  body: string;
  /** Sample values for "Send me a test". */
  sample: Record<string, string>;
}

export const TEMPLATE_SPECS = {
  "account.verify_email": { name: "Verify your email", channels: ["email"], vars: ["link"], subject: "Verify your email for {{site}}", body: "Hi {{name}},\n\nConfirm your email address to start buying courses. This link works for 24 hours:\n{{link}}", sample: { link: "https://example.com/verify-email?token=sample" } },
  "account.reset_password": { name: "Reset your password", channels: ["email"], vars: ["link"], subject: "Reset your {{site}} password", body: "Hi {{name}},\n\nChoose a new password. This link works for 1 hour. If you didn't ask for it, ignore this email.\n{{link}}", sample: { link: "https://example.com/reset-password?token=sample" } },
  "account.password_changed": { name: "Password changed", channels: ["email"], vars: [], subject: "Your {{site}} password was changed", body: "Hi {{name}},\n\nIf this wasn't you, reset your password straight away and contact support.", sample: {} },
  "account.invited": { name: "Account created by an administrator", channels: ["email"], vars: ["link"], subject: "Your {{site}} account", body: "Hi {{name}},\n\nAn account was created for you. Choose a password to start. This link works for 7 days:\n{{link}}", sample: { link: "https://example.com/reset-password?token=sample" } },
  "account.otp": { name: "Login OTP", channels: ["sms"], vars: ["code"], subject: "Your {{site}} OTP", body: "Your {{site}} OTP is {{code}}. It is valid for 5 minutes. Do not share it.", sample: { code: "123456" } },

  "orders.confirmed": { name: "Order confirmed", channels: ["email", "in_app"], vars: ["orderNo", "invoiceLine"], subject: "Order {{orderNo}} confirmed", body: "Thank you, {{name}}. Your access is ready.{{invoiceLine}}", sample: { orderNo: "SC-2026-000123", invoiceLine: " Invoice SC-INV-2026-000045 is in your order history." } },
  "orders.invoice": { name: "Invoice resent", channels: ["email"], vars: ["orderNo", "invoiceNo"], subject: "Invoice {{invoiceNo}}", body: "Your GST invoice for order {{orderNo}} is in your order history.", sample: { orderNo: "SC-2026-000123", invoiceNo: "SC-INV-2026-000045" } },
  "orders.refund_requested": { name: "Refund requested", channels: ["email"], vars: ["orderNo"], subject: "Refund requested for order {{orderNo}}", body: "We will review it within 3 working days.", sample: { orderNo: "SC-2026-000123" } },
  "orders.refund_approved": { name: "Refund approved", channels: ["email", "in_app"], vars: ["orderNo", "creditNoteNo"], subject: "Refund approved: {{orderNo}}", body: "Credit note {{creditNoteNo}} is in your order history.", sample: { orderNo: "SC-2026-000123", creditNoteNo: "SC-CN-2026-000007" } },
  "orders.refund_rejected": { name: "Refund not approved", channels: ["email", "in_app"], vars: ["orderNo", "note"], subject: "Refund update: {{orderNo}}", body: "{{note}}", sample: { orderNo: "SC-2026-000123", note: "More than 20% of the course is complete, so it can't be refunded." } },
  "membership.renewal_due": { name: "Membership renewal due", channels: ["email", "in_app"], vars: ["plan", "amount", "orderNo", "graceDays"], subject: "Renew your membership", body: "Your {{plan}} membership is due for renewal. Pay {{amount}} for order {{orderNo}} within {{graceDays}} days to keep access. Your courses stay open until then.", sample: { plan: "Pro", amount: "₹999", orderNo: "SC-2026-000124", graceDays: "3" } },
  "membership.cancelled": { name: "Membership will not renew", channels: ["email"], vars: ["periodEnd"], subject: "Your membership will not renew", body: "Access continues until {{periodEnd}}.", sample: { periodEnd: "28 Dec 2026" } },

  "learning.certificate_issued": { name: "Certificate issued", channels: ["email", "in_app"], vars: ["course"], subject: "Your certificate: {{course}}", body: "Congratulations on completing {{course}}. Your certificate is ready in your account.", sample: { course: "Research Design Foundations" } },

  "live.registered": { name: "Live session registration", channels: ["email"], vars: ["session", "time"], subject: "You're registered: {{session}}", body: "It starts {{time}}. You'll get reminders 24 hours and 1 hour before. The join link appears on the session page 15 minutes before the start.", sample: { session: "Writing your literature review", time: "5 Dec 2026, 6:00 pm IST" } },
  "live.waitlisted": { name: "Live session waitlist", channels: ["email"], vars: ["session"], subject: "You're on the waitlist: {{session}}", body: "The session is full. We'll email you if a seat opens up.", sample: { session: "Writing your literature review" } },
  "live.waitlist_promoted": { name: "Seat opened from the waitlist", channels: ["email", "in_app"], vars: ["session", "time"], subject: "A seat opened up: {{session}}", body: "You've been moved off the waitlist and are now registered. It starts {{time}}.", sample: { session: "Writing your literature review", time: "5 Dec 2026, 6:00 pm IST" } },
  "live.rescheduled": { name: "Live session time changed", channels: ["email", "in_app"], vars: ["session", "time"], subject: "Time changed: {{session}}", body: "The new start is {{time}}.", sample: { session: "Writing your literature review", time: "6 Dec 2026, 6:00 pm IST" } },
  "live.cancelled": { name: "Live session cancelled", channels: ["email", "in_app"], vars: ["session", "time", "refundLine"], subject: "Cancelled: {{session}}", body: "The session on {{time}} was cancelled.{{refundLine}}", sample: { session: "Writing your literature review", time: "5 Dec 2026, 6:00 pm IST", refundLine: " Your ticket is refunded in full." } },
  "live.reminder": { name: "Live session reminder (24 hours and 1 hour)", channels: ["email", "in_app"], vars: ["session", "time", "due"], subject: "Reminder: {{session}} starts {{due}}", body: "{{session}} starts at {{time}}. The join link appears on the session page 15 minutes before the start.", sample: { session: "Writing your literature review", time: "5 Dec 2026, 6:00 pm IST", due: "tomorrow" } },

  "mentoring.booked": { name: "Mentoring booked", channels: ["email", "in_app"], vars: ["time"], subject: "Your mentoring session is booked", body: "It is on {{time}}. You will get reminders 24 hours and 1 hour before. The meeting link is on your Mentoring page.", sample: { time: "5 Dec 2026, 11:00 am IST" } },
  "mentoring.cancelled": { name: "Mentoring cancelled", channels: ["email"], vars: ["outcome"], subject: "Your mentoring session was cancelled", body: "{{outcome}}", sample: { outcome: "Your payment is being refunded." } },
  "mentoring.rescheduled": { name: "Mentoring rescheduled", channels: ["email"], vars: ["time"], subject: "Your mentoring session was rescheduled", body: "New time: {{time}}.", sample: { time: "6 Dec 2026, 11:00 am IST" } },
  "mentoring.reminder": { name: "Mentoring reminder (24 hours and 1 hour)", channels: ["email", "in_app"], vars: ["with", "time", "due", "duration", "where"], subject: "Reminder: mentoring with {{with}} {{due}}", body: "The {{duration}}-minute session is at {{time}}. {{where}}", sample: { with: "Dr. Kavita Menon", time: "5 Dec 2026, 11:00 am IST", due: "tomorrow", duration: "30", where: "The meeting link is on your Mentoring page." } },

  "support.doubt_answered": { name: "Doubt answered", channels: ["email", "in_app"], vars: ["instructor", "title"], subject: "Your doubt was answered", body: "{{instructor}} answered “{{title}}”. Read it and rate the answer in your account.", sample: { instructor: "Dr. Ananya Rao", title: "t-test or Mann-Whitney?" } },
  "support.doubt_overdue": { name: "Doubts past the deadline (to support)", channels: ["email"], vars: ["count", "list"], subject: "{{count}} doubts past the answer deadline", body: "{{list}}", sample: { count: "2", list: "- t-test or Mann-Whitney?\n- How to cite a dataset?" } },
  "support.ticket_received": { name: "Ticket received", channels: ["email"], vars: ["ticketNo"], subject: "We received your request {{ticketNo}}", body: "We reply within 1 working day. You can follow it under Help, Tickets.", sample: { ticketNo: "TK-1042" } },
  "support.ticket_reply": { name: "Ticket reply", channels: ["email", "in_app"], vars: ["ticketNo", "subject", "reply"], subject: "Reply on {{ticketNo}}: {{subject}}", body: "{{reply}}", sample: { ticketNo: "TK-1042", subject: "Invoice missing", reply: "We have sent the invoice again." } },
} satisfies Record<string, TemplateSpec>;

export type TemplateKey = keyof typeof TEMPLATE_SPECS;
export const TEMPLATE_KEYS = Object.keys(TEMPLATE_SPECS) as TemplateKey[];
export const isTemplateKey = (k: string): k is TemplateKey => k in TEMPLATE_SPECS;

/** Fills `{{var}}` in. A variable with no value becomes empty, so a message never shows raw braces. */
export function fillTemplate(text: string, vars: Record<string, string | undefined>) {
  return text.replace(/\{\{(\w+)\}\}/g, (_, k: string) => vars[k] ?? "");
}

/** The default templates, in the shape the admin screen edits. A saved row with the same key replaces its default. */
export function defaultTemplates(): NotificationTemplate[] {
  return TEMPLATE_KEYS.map((key) => {
    const s: TemplateSpec = TEMPLATE_SPECS[key];
    return { id: `t-${key}`, key, name: s.name, channels: [...s.channels], subject: s.subject, body: s.body, enabled: true };
  });
}

/** Saved templates over the defaults, in registry order. */
export function mergeTemplates(saved: NotificationTemplate[]): NotificationTemplate[] {
  return defaultTemplates().map((d) => saved.find((s) => s.key === d.key) ?? d);
}
