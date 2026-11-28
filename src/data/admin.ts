import type { NotificationTemplate, SiteContent, SiteSettings } from "~/lib/types";
import { FAQ } from "./faq";
import { LEGAL } from "./legal";

export const DEFAULT_SETTINGS: SiteSettings = {
  branding: { name: "ShodhCoach", tagline: "Learning and support for PhD scholars in India.", supportEmail: "support@shodhcoach.in", whatsapp: "919800000000" },
  tax: { legalName: "ShodhCoach (placeholder legal name)", gstin: "27AAAAA0000A1Z5", stateCode: "27", sac: "999293", address: "Pune, Maharashtra, India", defaultRateBp: 1800 },
  refund: { windowDays: 7, maxConsumedPct: 20, sessionHours: 24, membershipHours: 48 },
  integrations: {
    razorpay: { enabled: true, mode: "test", keyId: "rzp_test_xxxxxxxxxxxx" },
    mux: { enabled: true, tokenId: "mux_xxxxxxxx" },
    email: { enabled: true, provider: "Amazon SES" },
    google: { enabled: true, clientId: "000000000000-xxxx.apps.googleusercontent.com" },
  },
  maintenance: { on: false, message: "We are making improvements and will be back shortly." },
  certificate: { signatory: "Dr. Ananya Rao", signatoryTitle: "Domain lead, ShodhCoach", minCompletionPct: 100 },
};

export const DEFAULT_SITE_CONTENT: SiteContent = {
  hero: { title: "Know exactly what to do next in your PhD", subtitle: "Learn from experts, get help when you are stuck, and move through every stage from topic selection to the viva. We teach you to do your own research and never do it for you." },
  banner: { enabled: false, text: "Early-bird offer: 20% off selected courses with code EARLYBIRD20.", href: "/courses" },
  homeSections: [
    { id: "stages", label: "PhD journey, stage by stage", enabled: true }, { id: "featured", label: "Featured courses", enabled: true }, { id: "bundles", label: "Bundles", enabled: true },
    { id: "live", label: "Upcoming live sessions", enabled: true }, { id: "why", label: "Why ShodhCoach", enabled: true }, { id: "teachers", label: "Instructors", enabled: true }, { id: "testimonials", label: "Testimonials", enabled: true },
  ],
  menu: [{ href: "/roadmap", label: "Roadmap" }, { href: "/courses", label: "Courses" }, { href: "/live", label: "Live" }, { href: "/mentors", label: "Mentors" }, { href: "/pricing", label: "Pricing" }],
  pages: LEGAL.map((l) => ({ slug: l.slug, title: l.title, updated: l.updated, published: true, sections: l.sections })),
  faqs: FAQ.flatMap((g, gi) => g.items.map((it, i) => ({ id: `faq-${gi}-${i}`, group: g.group, q: it.q, a: it.a }))),
  seo: { title: "ShodhCoach: courses and support for PhD scholars", description: "Courses, live sessions and mentoring that guide research scholars from topic selection to the viva, ethically." },
};

export const TEMPLATES: NotificationTemplate[] = [
  { id: "t-verify", key: "account.verify_email", name: "Verify your email", channels: ["email"], subject: "Verify your email for {{site}}", body: "Hi {{name}}, confirm your email address to start buying courses. This link works for 24 hours: {{link}}", enabled: true },
  { id: "t-reset", key: "account.reset_password", name: "Reset your password", channels: ["email"], subject: "Reset your {{site}} password", body: "Hi {{name}}, choose a new password using this link (valid 1 hour): {{link}}", enabled: true },
  { id: "t-otp", key: "account.otp", name: "Login OTP", channels: ["sms"], subject: "Your {{site}} OTP", body: "Your OTP is {{code}}. It is valid for 5 minutes. Do not share it.", enabled: true },
  { id: "t-order", key: "orders.confirmed", name: "Order confirmed", channels: ["email", "in_app"], subject: "Order {{orderNo}} confirmed", body: "Thank you, {{name}}. Your access is ready. Invoice {{invoiceNo}} is in your order history.", enabled: true },
  { id: "t-refund", key: "orders.refund_decision", name: "Refund decision", channels: ["email", "in_app"], subject: "Refund update: {{orderNo}}", body: "Your refund request was {{decision}}. {{note}}", enabled: true },
  { id: "t-session-24", key: "live.reminder_24h", name: "Session reminder, 24 hours", channels: ["email", "whatsapp", "in_app"], subject: "Tomorrow: {{session}}", body: "Reminder: {{session}} starts at {{time}}. The join link appears 15 minutes before.", enabled: true },
  { id: "t-session-1", key: "live.reminder_1h", name: "Session reminder, 1 hour", channels: ["email", "whatsapp", "in_app"], subject: "Starting soon: {{session}}", body: "{{session}} starts in one hour at {{time}}.", enabled: true },
  { id: "t-cert", key: "learning.certificate_issued", name: "Certificate issued", channels: ["email", "in_app"], subject: "Your certificate: {{course}}", body: "Congratulations on completing {{course}}. Your certificate is ready.", enabled: true },
  { id: "t-doubt", key: "support.doubt_answered", name: "Doubt answered", channels: ["email", "in_app"], subject: "Your doubt was answered", body: "{{instructor}} replied to: {{title}}", enabled: true },
  { id: "t-membership", key: "orders.membership_payment_failed", name: "Membership payment failed", channels: ["email", "in_app"], subject: "We could not renew your membership", body: "We will retry for {{graceDays}} days. Update your payment method to keep access.", enabled: true },
];
