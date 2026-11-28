import type { Announcement, Subscription } from "~/lib/types";
import type { AppState, AppNotification, AuditEntry, Certificate, Doubt, Enrolment, MentoringBooking, SessionFeedback, SupportTicket, Lead, LessonProgress, Order, QuizAttempt, SessionRegistration, Submission } from "~/lib/types";

import { BUNDLES, COURSES } from "./courses";
import { COUPONS, HELP_ARTICLES, PLANS, SESSIONS, TESTIMONIALS } from "./content";
import { INSTRUCTORS, MENTORS, RESOURCES, USERS } from "./people";
import { STAGES } from "./stages";
import { buildAssessments } from "./assessments";
import { DEFAULT_SETTINGS, DEFAULT_SITE_CONTENT, TEMPLATES } from "./admin";
import { ROLE_PERMISSIONS } from "./roles";
import { buildReviews } from "./reviews";
import { CATEGORIES } from "./taxonomy";

/** Bump when seed data changes in a way that should reset every browser's saved demo data. */
export const SEED_VERSION = "b7-1";

const billing = (name: string, email: string) => ({ name, email, stateCode: "27", address: "Pune, Maharashtra" });

const ORDERS: Order[] = [
  { id: "o1", orderNo: "SC-26-000012", userId: "u-priya", status: "paid", method: "upi", paymentRef: "pay_demo_001", invoiceNo: "SC/2026-27/000012",
    items: [
      { type: "course", id: "c01", title: "Starting Your PhD Right", unitPaise: 149900, discountPaise: 0, totalPaise: 149900 },
      { type: "course", id: "c03", title: "Reference Management with Zotero / Mendeley", unitPaise: 99900, discountPaise: 0, totalPaise: 99900 },
    ],
    subtotalPaise: 249800, discountPaise: 0, totalPaise: 249800, billing: billing("Priya Menon", "priya@demo.shodhcoach.in"),
    createdAt: "2026-10-10T07:10:00.000Z", paidAt: "2026-10-10T07:11:00.000Z" },
  { id: "o2", orderNo: "SC-26-000031", userId: "u-priya", status: "paid", method: "card", paymentRef: "pay_demo_002", invoiceNo: "SC/2026-27/000031", couponCode: "WELCOME10",
    items: [{ type: "course", id: "c04", title: "Literature Search Strategies", unitPaise: 179900, discountPaise: 17990, totalPaise: 161910 }],
    subtotalPaise: 179900, discountPaise: 17990, totalPaise: 161910, billing: billing("Priya Menon", "priya@demo.shodhcoach.in"),
    createdAt: "2026-11-02T10:20:00.000Z", paidAt: "2026-11-02T10:21:00.000Z" },
  { id: "o3", orderNo: "SC-26-000018", userId: "u-rajesh", status: "paid", method: "netbanking", paymentRef: "pay_demo_003", invoiceNo: "SC/2026-27/000018",
    items: [{ type: "course", id: "c12", title: "SPSS for Researchers", unitPaise: 349900, discountPaise: 0, totalPaise: 349900 }],
    subtotalPaise: 349900, discountPaise: 0, totalPaise: 349900, billing: { ...billing("Rajesh Kumar", "rajesh@demo.shodhcoach.in"), stateCode: "07", address: "New Delhi" },
    createdAt: "2026-10-18T13:40:00.000Z", paidAt: "2026-10-18T13:41:00.000Z" },
];

const enrol = (id: string, userId: string, courseId: string, source: Enrolment["source"], at: string, orderId?: string): Enrolment => {
  const start = new Date(at);
  const course = COURSES.find((c) => c.id === courseId);
  const expires = course?.accessDays ? new Date(start.getTime() + course.accessDays * 86400000).toISOString() : null;
  return { id, userId, courseId, source, orderId, startsAt: at, expiresAt: expires, status: "active" };
};

const ENROLMENTS: Enrolment[] = [
  enrol("e1", "u-priya", "c00", "free", "2026-10-04T09:00:00.000Z"),
  enrol("e2", "u-priya", "c01", "purchase", "2026-10-10T07:11:00.000Z", "o1"),
  enrol("e3", "u-priya", "c03", "purchase", "2026-10-10T07:11:00.000Z", "o1"),
  enrol("e4", "u-priya", "c04", "purchase", "2026-11-02T10:21:00.000Z", "o2"),
  enrol("e5", "u-rajesh", "c12", "purchase", "2026-10-18T13:41:00.000Z", "o3"),
];
// A Premium member has every published course until the period ends.
for (const c of COURSES.filter((x) => x.status === "published")) {
  ENROLMENTS.push({ id: `e-m-${c.id}`, userId: "u-premium", courseId: c.id, source: "membership", startsAt: "2026-11-20T10:00:00.000Z", expiresAt: "2027-11-20T10:00:00.000Z", status: "active" });
}
ENROLMENTS[1].completedAt = "2026-10-28T11:00:00.000Z";

function progressFor(userId: string, courseId: string, upTo: number): LessonProgress[] {
  const course = COURSES.find((c) => c.id === courseId)!;
  return course.sections.flatMap((s) => s.lessons).slice(0, upTo).map((l) => ({
    userId, courseId, lessonId: l.id, status: "completed" as const, positionSec: l.durationMin * 60,
    completedAt: "2026-10-20T10:00:00.000Z",
  }));
}
const PROGRESS: LessonProgress[] = [
  ...progressFor("u-priya", "c00", 3),
  ...progressFor("u-priya", "c01", 9),
  ...progressFor("u-priya", "c03", 2),
  ...progressFor("u-priya", "c04", 4),
  ...progressFor("u-rajesh", "c12", 5),
];

const { quizzes: QUIZZES, assignments: ASSIGNMENTS } = buildAssessments(COURSES);
const doneLessons = new Set(PROGRESS.filter((p) => p.status === "completed").map((p) => p.lessonId));

// Learners who completed a quiz lesson passed it; who completed an assignment lesson got graded feedback.
const QUIZ_ATTEMPTS: QuizAttempt[] = QUIZZES.filter((q) => doneLessons.has(q.lessonId)).map((q) => {
  const owner = PROGRESS.find((p) => p.lessonId === q.lessonId)!;
  return {
    id: `qa-${q.id}`, userId: owner.userId, quizId: q.id, courseId: q.courseId, scorePct: 100, passed: true, createdAt: "2026-10-20T10:00:00.000Z",
    answers: Object.fromEntries(q.questions.map((x) => [x.id, x.correct])),
  };
});
const SUBMISSIONS: Submission[] = ASSIGNMENTS.filter((a) => doneLessons.has(a.lessonId)).map((a) => {
  const owner = PROGRESS.find((p) => p.lessonId === a.lessonId)!;
  return {
    id: `sub-${a.id}`, assignmentId: a.id, courseId: a.courseId, userId: owner.userId, status: "graded" as const, grade: 82,
    text: "My plan is to start from my research question, review three recent studies and then test the approach on a small sample before the full study.",
    submittedAt: "2026-10-20T10:00:00.000Z", gradedAt: "2026-10-22T09:30:00.000Z",
    feedback: "A clear plan with reasons for each step. Next time say which three studies you will start with, and how you will judge whether the small sample worked.",
  };
});
const DOUBTS: Doubt[] = [{
  id: "d1", userId: "u-priya", courseId: "c01", lessonId: "c01-s1-l2", category: "course", title: "How detailed should the first-year timeline be?", status: "answered", createdAt: "2026-10-12T08:00:00.000Z",
  text: "How detailed should the first-year timeline be? Should I list every month?",
  replies: [{ id: "d1-r1", by: "u-ananya", byName: "Dr. Ananya Rao", role: "staff", createdAt: "2026-10-13T06:40:00.000Z", text: "Quarter by quarter is enough in year one, with two or three concrete outputs per quarter. You can refine the next quarter each time you meet your supervisor." }],
}];

const SUBSCRIPTIONS: Subscription[] = [
  { id: "sub-2", userId: "u-premium", planId: "p-premium", billing: "annual", status: "active", startedAt: "2026-11-20T10:00:00.000Z", currentPeriodEnd: "2027-11-20T10:00:00.000Z", cancelAtPeriodEnd: false },
  { id: "sub-1", userId: "u-rajesh", planId: "p-pro", billing: "monthly", status: "active", startedAt: "2026-11-05T10:00:00.000Z", currentPeriodEnd: "2026-12-05T10:00:00.000Z", cancelAtPeriodEnd: false },
];

DOUBTS.push({
  id: "d2", userId: "u-priya", title: "Which reference manager should I standardise on?", category: "tools", status: "in_progress", createdAt: "2026-11-26T09:00:00.000Z",
  text: "My supervisor uses Mendeley but I started with Zotero. Is it worth switching, or can I export everything later?", attachments: [], replies: [],
});

const BOOKINGS: MentoringBooking[] = [{
  id: "mb1", mentorId: "u-ananya", userId: "u-priya", startsAt: "2026-11-10T13:00:00.000Z", durationMin: 30, status: "completed", paidWith: "order", pricePaise: 99900,
  agenda: "Review my draft research question and decide between two possible topics.", attachments: ["draft-research-question.pdf"], meetingUrl: "https://meet.example.com/shodhcoach-mentor-mb1",
  notes: "We narrowed the topic to employee engagement in hybrid work. The main gap is a lack of Indian mid-size firm samples. Next step: write a one-page justification and test it with your supervisor.",
  actionItems: [{ id: "ai1", text: "Write a one-page justification of the topic", done: true }, { id: "ai2", text: "Share the draft with your supervisor before the next meeting", done: false }],
  rescheduledCount: 0, createdAt: "2026-11-05T09:00:00.000Z",
}];

const TICKETS: SupportTicket[] = [{
  id: "t1", ticketNo: "TK-0007", userId: "u-priya", category: "payment", priority: "high", subject: "Name on my invoice is wrong", status: "resolved",
  createdAt: "2026-11-03T08:00:00.000Z", updatedAt: "2026-11-04T10:30:00.000Z",
  messages: [
    { id: "t1-m1", by: "u-priya", byName: "Priya Menon", role: "learner", createdAt: "2026-11-03T08:00:00.000Z", text: "My invoice for the literature search course shows my first name only. Can it be corrected?" },
    { id: "t1-m2", by: "u-support", byName: "ShodhCoach Support", role: "staff", createdAt: "2026-11-04T10:30:00.000Z", text: "We have reissued the invoice with your full name. You can download it from Orders." },
  ],
}];

const FEEDBACK: SessionFeedback[] = [];

const ANNOUNCEMENTS: Announcement[] = [{
  id: "an1", courseId: "c01", authorId: "u-ananya", title: "New worksheet added to week 2", createdAt: "2026-11-20T09:00:00.000Z",
  body: "I added a supervisor-meeting worksheet to the second section. Print it before your next meeting and bring your questions.",
}];

const reg = (id: string, sessionId: string, userId: string, name: string, email: string): SessionRegistration => ({
  id, sessionId, userId, name, email, status: "registered", createdAt: "2026-11-25T10:00:00.000Z",
});
const REGISTRATIONS: SessionRegistration[] = [
  reg("rg1", "s01", "u-priya", "Priya Menon", "priya@demo.shodhcoach.in"),
  reg("rg2", "s02", "u-priya", "Priya Menon", "priya@demo.shodhcoach.in"),
  reg("rg3", "s02", "u-rajesh", "Rajesh Kumar", "rajesh@demo.shodhcoach.in"),
  reg("rg4", "s04", "u-rajesh", "Rajesh Kumar", "rajesh@demo.shodhcoach.in"),
  { ...reg("rg5", "s09", "u-priya", "Priya Menon", "priya@demo.shodhcoach.in"), status: "attended" },
];

const CERTIFICATES: Certificate[] = [
  { id: "ct1", certificateNo: "SC-C-7K3M9Q2X", userId: "u-priya", courseId: "c01", recipientName: "Priya Menon", title: "Starting Your PhD Right: Mindset, Planning & Supervisor Relationship", hours: 2, type: "completion", issuedAt: "2026-10-28T11:01:00.000Z", status: "valid" },
  { id: "ct2", certificateNo: "SC-C-4H8N2R6D", userId: "u-s03", courseId: "c01", recipientName: "Kabir Reddy", title: "Starting Your PhD Right: Mindset, Planning & Supervisor Relationship", hours: 2, type: "completion", issuedAt: "2026-10-30T08:00:00.000Z", status: "revoked", revokedReason: "Issued in error" },
];

const NOTIFICATIONS: AppNotification[] = [
  { id: "n1", userId: "u-priya", category: "live", title: "Webinar tomorrow", body: "How to choose a researchable PhD topic starts at 6:30 pm IST.", href: "/live/choose-a-researchable-topic", createdAt: "2026-12-02T08:00:00.000Z", read: false },
  { id: "n2", userId: "u-priya", category: "learning", title: "Certificate issued", body: "Your certificate for Starting Your PhD Right is ready.", href: "/certificates", createdAt: "2026-10-28T11:01:00.000Z", read: true },
  { id: "n3", userId: "u-priya", category: "orders", title: "Order confirmed", body: "We received your payment of ₹1,619.10 for Literature Search Strategies.", href: "/orders", createdAt: "2026-11-02T10:22:00.000Z", read: true },
];

const LEADS: Lead[] = [
  { id: "l1", type: "newsletter", email: "ravi.k@example.in", createdAt: "2026-11-25T10:00:00.000Z" },
  { id: "l2", type: "webinar", name: "Tanvi Shah", email: "tanvi.shah@example.in", createdAt: "2026-11-26T14:20:00.000Z" },
  { id: "l3", type: "institutional", name: "Dr. A. Bose", email: "dean.research@example-univ.edu.in", institution: "Example University", message: "We would like to discuss research methodology coursework for 120 scholars.", createdAt: "2026-11-27T09:15:00.000Z" },
  { id: "l4", type: "contact", name: "Pooja Verma", email: "pooja.verma@example.in", message: "Do you offer a payment plan for the Complete PhD Journey bundle?", createdAt: "2026-11-27T17:40:00.000Z" },
];

const AUDIT: AuditEntry[] = [
  { id: "a1", actorId: "u-admin", action: "course.published", entity: "Course c14", detail: "Published PLS-SEM with SmartPLS", createdAt: "2026-11-12T09:30:00.000Z" },
  { id: "a2", actorId: "u-finance", action: "coupon.created", entity: "Coupon EARLYBIRD20", detail: "20% off, max ₹1,500, limit 100", createdAt: "2026-11-15T10:05:00.000Z" },
  { id: "a3", actorId: "u-support", action: "enrolment.granted", entity: "User u-s03", detail: "Manual enrolment in c01 after offline payment", createdAt: "2026-11-18T15:45:00.000Z" },
];

export function createSeedState(): AppState {
  return structuredClone({
    seedVersion: SEED_VERSION,
    sessionUserId: null,
    users: USERS, instructors: INSTRUCTORS, mentors: MENTORS, stages: STAGES, categories: CATEGORIES,
    courses: COURSES, bundles: BUNDLES, sessions: SESSIONS, resources: RESOURCES, testimonials: TESTIMONIALS,
    helpArticles: HELP_ARTICLES, plans: PLANS, coupons: COUPONS,
    carts: {}, orders: ORDERS, enrolments: ENROLMENTS, progress: PROGRESS, reviews: buildReviews(COURSES),
    registrations: REGISTRATIONS, certificates: CERTIFICATES,
    refunds: [], subscriptions: SUBSCRIPTIONS, bookings: BOOKINGS, tickets: TICKETS, sessionFeedback: FEEDBACK, announcements: ANNOUNCEMENTS, settings: DEFAULT_SETTINGS, siteContent: DEFAULT_SITE_CONTENT, templates: TEMPLATES, rolePermissions: ROLE_PERMISSIONS,
    quizzes: QUIZZES, quizAttempts: QUIZ_ATTEMPTS, assignments: ASSIGNMENTS, submissions: SUBMISSIONS, doubts: DOUBTS, notifications: NOTIFICATIONS,
    leads: LEADS, mailbox: [], tokens: [], audit: AUDIT, counters: { order: 40, invoice: 40 },
  });
}


/**
 * The starting state in API mode: no demo data at all. The catalogue arrives from /api/public and the logged-in user's own
 * data from the server. Settings, content defaults and the role table stay so pages have something to read while loading.
 */
export function createEmptyState(): AppState {
  const seed = createSeedState() as unknown as Record<string, unknown>;
  const empty: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(seed)) empty[k] = Array.isArray(v) ? [] : v && typeof v === "object" && ["carts"].includes(k) ? {} : v;
  return empty as unknown as AppState;
}
