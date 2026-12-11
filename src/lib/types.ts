// Domain model for the frontend prototype. Money is integer paise; dates are ISO 8601 UTC strings.
// These shapes are the contract the real API/database will implement later (docs/brd-v2.txt, section 18).

export type Role =
  | "learner"
  | "instructor"
  | "mentor"
  | "ta"
  | "support"
  | "content_manager"
  | "finance"
  | "super_admin";

export type Channel = "email" | "whatsapp" | "sms" | "in_app";
export type NotifCategory = "account" | "orders" | "learning" | "live" | "mentoring" | "support" | "marketing";
export type NotifPrefs = Record<NotifCategory, Record<Channel, boolean>>;

export interface ScholarProfile {
  discipline: string;
  status: string; // aspirant | year_1 ... | thesis_writing | submitted
  stageId: number;
  mode: "full_time" | "part_time";
  institution: string;
  topic?: string;
  methodology: "quantitative" | "qualitative" | "mixed" | "undecided";
  tools: string[];
  challenges: string[];
  goals: string[];
  bio?: string;
  links?: { orcid?: string; googleScholar?: string; linkedin?: string; researchGate?: string };
}

export interface User {
  id: string;
  email: string;
  password: string; // prototype only: plain text, never do this for real
  fullName: string;
  mobile?: string;
  avatarUrl?: string;
  roles: Role[];
  status: "active" | "blocked";
  emailVerified: boolean;
  onboarded: boolean;
  policiesAccepted: boolean;
  marketingOptIn: boolean;
  createdAt: string;
  lastLoginAt?: string;
  profile?: ScholarProfile;
  notifPrefs: NotifPrefs;
  timeZone?: string; // IANA zone, default Asia/Kolkata
  deletionRequestedAt?: string;
}

export interface InstructorProfile {
  userId: string;
  headline: string;
  bio: string;
  credentials: string[];
  isLead?: boolean;
}

export interface PhdStage {
  id: number;
  slug: string;
  title: string;
  summary: string;
  outcomes: string[];
}

export interface Category {
  id: string;
  slug: string;
  name: string;
}

export type CourseType = "self_paced" | "cohort" | "workshop" | "hybrid";
export type CourseLevel = "beginner" | "intermediate" | "advanced";
export type CourseStatus = "draft" | "in_review" | "published" | "unlisted" | "archived";
export type LessonType = "video" | "text" | "pdf" | "file" | "quiz" | "assignment" | "live" | "link";

export interface Lesson {
  id: string;
  title: string;
  type: LessonType;
  durationMin: number;
  isPreview: boolean;
  dripDays?: number;
  body?: string; // text lessons
  url?: string; // external link lessons
  quizId?: string;
  assignmentId?: string;
  liveSessionId?: string;
  resourceIds?: string[];
  /**
   * A video lesson's YouTube video id (11 characters). Only course editors receive it with the course; learners get it from
   * /api/learn/lessons/[id]/playback after the access check.
   */
  youtubeId?: string;
  /** API mode: the uploaded PDF or file of a pdf/file lesson, downloaded from /api/learn/lessons/[id]/file. */
  fileName?: string;
}

export interface Section {
  id: string;
  title: string;
  lessons: Lesson[];
}

export interface Course {
  id: string;
  slug: string;
  title: string;
  subtitle: string;
  description: string;
  outcomes: string[];
  audience: string[];
  prerequisites: string[];
  faqs: { q: string; a: string }[];
  type: CourseType;
  level: CourseLevel;
  language: string;
  stageId: number;
  categoryId: string;
  tools: string[];
  instructorIds: string[];
  pricePaise: number;
  compareAtPaise?: number;
  saleEndsAt?: string;
  gstRateBp: number;
  accessDays: number | null; // null = lifetime
  status: CourseStatus;
  publishedAt: string;
  rating: number;
  ratingCount: number;
  enrolmentCount: number;
  hue: number; // cover colour (0-360), the prototype has no image uploads
  badges: ("bestseller" | "new" | "live")[];
  cohort?: { startsAt: string; endsAt: string; seats: number; seatsLeft: number };
  /** Lessons unlock in order: each needs the one before it to be completed. */
  sequential?: boolean;
  sections: Section[];
  seoTitle?: string;
  seoDescription?: string;
  reviewNote?: string;
}

export interface Bundle {
  id: string;
  slug: string;
  title: string;
  subtitle: string;
  description: string;
  type: "stage" | "tool" | "journey";
  stageId?: number;
  courseIds: string[];
  extras: string[]; // e.g. "2 data clinics", "1 work review"
  pricePaise: number;
  isLearningPath: boolean;
  status: "draft" | "published" | "archived";
  hue: number;
}

export type SessionType = "live_class" | "workshop" | "webinar" | "office_hours" | "clinic" | "guest_talk" | "writing";
export interface LiveSession {
  id: string;
  slug: string;
  title: string;
  description: string;
  type: SessionType;
  startsAt: string;
  durationMin: number;
  hostIds: string[];
  capacity?: number;
  registered: number;
  access: "public" | "registered" | "course" | "paid";
  courseId?: string;
  stageId?: number;
  pricePaise?: number;
  joinUrl: string;
  status: "scheduled" | "live" | "ended" | "cancelled";
  recordingAvailable?: boolean;
  materials: { label: string; when: "before" | "after" }[];
  /** The session is streamed on YouTube Live (public). Viewers get the stream from /api/live/[id]/stream after the access check. */
  hasStream?: boolean;
  /** The YouTube Live video id: only for hosts and session managers (the studio), so they can see and edit it. */
  youtubeId?: string;
}

export interface Mentor {
  userId: string;
  headline: string;
  bio: string;
  expertise: string[];
  tools: string[];
  languages: string[];
  price30Paise: number;
  price60Paise: number;
  rating: number;
  ratingCount: number;
  weekly: { weekday: number; start: string; end: string }[]; // weekday 0=Sun
  bufferMin: number;
  maxPerDay: number;
  /** The mentor's own meeting link (decision D6), shown only to the mentor, staff and booked learners. */
  meetingUrl?: string;
}

export type ResourceKind = "template" | "checklist" | "guide" | "dataset" | "syntax";
export interface ResourceItem {
  id: string;
  title: string;
  description: string;
  kind: ResourceKind;
  stageId: number;
  discipline: string;
  access: "free" | "registered" | "member" | "course";
  courseId?: string;
  sizeKb: number;
  format: string;
  downloads: number;
}

export interface Testimonial {
  id: string;
  name: string;
  roleLine: string;
  quote: string;
  courseId?: string;
  featured: boolean;
  consent: boolean;
}

export interface HelpArticle {
  id: string;
  slug: string;
  category: string;
  title: string;
  body: string;
  helpful: number;
}

export interface MembershipPlan {
  id: string;
  code: "basic" | "pro" | "premium";
  name: string;
  tagline: string;
  monthlyPaise: number;
  annualPaise: number;
  features: string[];
  highlight?: boolean;
  includesAllCourses: boolean;
  liveAccess: boolean;
  discountPct: number;
}

export interface Coupon {
  id: string;
  code: string;
  type: "percent" | "flat";
  value: number; // percent, or paise
  maxDiscountPaise?: number;
  minOrderPaise?: number;
  startsAt: string;
  endsAt: string;
  usageLimit?: number;
  perUserLimit?: number;
  used: number;
  firstPurchaseOnly: boolean;
  active: boolean;
}

export type CartItem = { type: "course" | "bundle" | "session"; id: string };

export interface Billing {
  name: string;
  email: string;
  stateCode: string;
  address: string;
  gstin?: string;
}

export interface OrderItem {
  type: "course" | "bundle" | "membership" | "session" | "mentoring";
  id: string;
  title: string;
  billing?: "monthly" | "annual"; // memberships
  unitPaise: number;
  discountPaise: number;
  totalPaise: number;
  gstRateBp?: number; // set by the server; the demo uses the default rate
}

export interface Order {
  id: string;
  orderNo: string;
  userId: string;
  items: OrderItem[];
  subtotalPaise: number;
  discountPaise: number;
  totalPaise: number;
  couponCode?: string;
  status: "pending" | "paid" | "failed" | "expired" | "refunded" | "partially_refunded";
  billing: Billing;
  method?: "upi" | "card" | "netbanking" | "wallet" | "offline" | "free";
  paymentRef?: string;
  invoiceNo?: string;
  failureReason?: string;
  refundedPaise?: number;
  createdAt: string;
  paidAt?: string;
  /** Set by the server: the seller's tax details fixed when the invoice was issued. */
  seller?: SiteSettings["tax"];
}

export interface Refund {
  id: string;
  orderId: string;
  orderNo: string;
  userId: string;
  amountPaise: number;
  itemIds: string[]; // order item ids (type:id) being refunded
  reason: string;
  status: "requested" | "approved" | "rejected";
  creditNoteNo?: string;
  note?: string;
  createdAt: string;
  decidedAt?: string;
}

export interface Subscription {
  id: string;
  userId: string;
  planId: string;
  billing: "monthly" | "annual";
  status: "active" | "past_due" | "expired";
  startedAt: string;
  currentPeriodEnd: string;
  cancelAtPeriodEnd: boolean;
  orderId?: string;
}

export interface Enrolment {
  id: string;
  userId: string;
  courseId: string;
  source: "purchase" | "bundle" | "membership" | "admin" | "free";
  orderId?: string;
  startsAt: string;
  expiresAt: string | null;
  status: "active" | "revoked" | "expired";
  completedAt?: string;
}

export interface LessonProgress {
  userId: string;
  lessonId: string;
  courseId: string;
  status: "in_progress" | "completed";
  positionSec: number;
  completedAt?: string;
}

export interface AppNotification {
  id: string;
  userId: string;
  category: NotifCategory;
  title: string;
  body: string;
  href?: string;
  createdAt: string;
  read: boolean;
}

export interface Lead {
  id: string;
  status?: "new" | "contacted" | "closed";
  note?: string;
  type: "newsletter" | "contact" | "institutional" | "webinar";
  name?: string;
  email: string;
  institution?: string;
  message?: string;
  createdAt: string;
}

export interface MailMessage {
  id: string;
  to: string;
  subject: string;
  body: string;
  link?: string;
  createdAt: string;
}

export interface AuthToken {
  token: string;
  userId: string;
  kind: "verify_email" | "reset_password";
  expiresAt: string;
  usedAt?: string;
}

export interface AuditEntry {
  id: string;
  actorId: string;
  action: string;
  entity: string;
  detail: string;
  createdAt: string;
}

export interface Review {
  id: string;
  courseId: string;
  userId?: string;
  authorName: string;
  rating: number; // 1-5
  text: string;
  createdAt: string;
  reply?: { by: string; text: string };
  status: "visible" | "hidden";
}

export interface SessionRegistration {
  id: string;
  sessionId: string;
  userId?: string; // guests register with name and email only
  name: string;
  email: string;
  status: "registered" | "waitlist" | "cancelled" | "attended" | "absent";
  createdAt: string;
}

export interface Certificate {
  id: string;
  certificateNo: string;
  userId: string;
  courseId?: string;
  bundleId?: string;
  recipientName: string;
  title: string;
  hours: number;
  type: "completion" | "participation" | "learning_path" | "distinction";
  issuedAt: string;
  status: "valid" | "revoked";
  revokedReason?: string;
  nameCorrection?: { requestedName: string; status: "pending" | "approved" | "rejected"; requestedAt: string };
}

export interface QuizQuestion {
  id: string;
  type: "single" | "multi" | "true_false";
  text: string;
  options: { id: string; text: string }[];
  correct: string[]; // option ids
  explanation: string;
}

export interface Quiz {
  id: string;
  courseId: string;
  lessonId: string;
  title: string;
  passPct: number;
  questions: QuizQuestion[];
}

export interface QuizAttempt {
  id: string;
  userId: string;
  quizId: string;
  courseId: string;
  answers: Record<string, string[]>; // question id -> chosen option ids
  scorePct: number;
  passed: boolean;
  createdAt: string;
}

export interface Assignment {
  id: string;
  courseId: string;
  lessonId: string;
  title: string;
  brief: string;
  rubric: string[];
  maxMb: number;
}

export interface Submission {
  id: string;
  assignmentId: string;
  courseId: string;
  userId: string;
  text: string;
  fileName?: string;
  status: "submitted" | "graded" | "revision";
  grade?: number; // 0-100
  feedback?: string;
  submittedAt: string;
  gradedAt?: string;
}

export type DoubtCategory = "course" | "tools" | "writing" | "career" | "other";
export interface Doubt {
  id: string;
  userId: string;
  courseId?: string; // empty for a general (out-of-scope) question
  lessonId?: string;
  title?: string;
  category?: DoubtCategory;
  text: string;
  attachments?: string[]; // file names: the demo stores no files
  /** Download links in API mode, one per attachment ("" when no file is stored). */
  attachmentUrls?: string[];
  status: "open" | "in_progress" | "answered" | "resolved" | "reopened";
  /** The answer deadline set by the server from the plan when asked (or reopened); the demo works it out from createdAt. */
  dueAt?: string;
  rating?: "helpful" | "not_helpful";
  assigneeId?: string;
  escalated?: boolean;
  createdAt: string;
  replies: { id: string; by: string; byName: string; role: "learner" | "staff"; text: string; createdAt: string }[];
}

export interface MentoringBooking {
  id: string;
  mentorId: string;
  userId: string;
  startsAt: string;
  durationMin: 30 | 60;
  agenda: string;
  attachments: string[];
  attachmentUrls?: string[];
  pricePaise: number; // what the learner paid, 0 when a credit was used
  paidWith: "order" | "credit";
  orderId?: string;
  status: "pending_payment" | "booked" | "completed" | "cancelled" | "no_show";
  meetingUrl: string;
  notes?: string; // written by the mentor after the session (FR-SUP-17)
  actionItems: { id: string; text: string; done: boolean }[];
  rescheduledCount: number;
  createdAt: string;
  cancelledAt?: string;
}

export type TicketCategory = "payment" | "access" | "technical" | "account" | "other";
export interface SupportTicket {
  id: string;
  ticketNo: string;
  userId: string;
  category: TicketCategory;
  priority: "low" | "normal" | "high";
  subject: string;
  status: "open" | "pending" | "resolved" | "closed"; // pending = waiting for the learner
  assigneeId?: string;
  internalNotes?: { id: string; by: string; byName: string; text: string; createdAt: string }[];
  messages: { id: string; by: string; byName: string; role: "learner" | "staff"; text: string; createdAt: string }[];
  createdAt: string;
  updatedAt: string;
}

export interface Announcement {
  id: string;
  courseId: string;
  authorId: string;
  title: string;
  body: string;
  createdAt: string;
}

export interface SessionFeedback {
  id: string;
  sessionId: string;
  userId: string;
  rating: number;
  comment: string;
  createdAt: string;
}

export interface SiteSettings {
  branding: { name: string; tagline: string; supportEmail: string; whatsapp: string };
  tax: { legalName: string; gstin: string; stateCode: string; sac: string; address: string; defaultRateBp: number };
  refund: { windowDays: number; maxConsumedPct: number; sessionHours: number; membershipHours: number };
  integrations: {
    razorpay: { enabled: boolean; mode: "test" | "live"; keyId: string };
    /** The YouTube channel the videos are on (for reference). Optional: settings saved before YouTube do not have it. */
    youtube?: { channelUrl: string };
    email: { enabled: boolean; provider: string };
    /** Whether Google sign-in is live, reported by the server from its environment (GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET); never saved. */
    google?: { enabled: boolean; clientId: string };
  };
  maintenance: { on: boolean; message: string };
  certificate: { signatory: string; signatoryTitle: string; minCompletionPct: number };
}

export interface SitePage {
  slug: string;
  title: string;
  updated: string;
  published: boolean;
  sections: { heading: string; body: string }[];
}

export interface SiteContent {
  hero: { title: string; subtitle: string };
  banner: { enabled: boolean; text: string; href: string };
  homeSections: { id: string; label: string; enabled: boolean }[];
  menu: { label: string; href: string }[];
  pages: SitePage[];
  faqs: { id: string; group: string; q: string; a: string }[];
  seo: { title: string; description: string };
}

export interface NotificationTemplate {
  id: string;
  key: string;
  name: string;
  channels: Channel[];
  subject: string;
  body: string;
  enabled: boolean;
}

export interface AppState {
  seedVersion: string;
  sessionUserId: string | null;
  users: User[];
  instructors: InstructorProfile[];
  mentors: Mentor[];
  stages: PhdStage[];
  categories: Category[];
  courses: Course[];
  bundles: Bundle[];
  sessions: LiveSession[];
  resources: ResourceItem[];
  testimonials: Testimonial[];
  helpArticles: HelpArticle[];
  plans: MembershipPlan[];
  coupons: Coupon[];
  carts: Record<string, CartItem[]>; // key: user id, or "anon"
  orders: Order[];
  enrolments: Enrolment[];
  progress: LessonProgress[];
  reviews: Review[];
  registrations: SessionRegistration[];
  certificates: Certificate[];
  refunds: Refund[];
  subscriptions: Subscription[];
  quizzes: Quiz[];
  quizAttempts: QuizAttempt[];
  assignments: Assignment[];
  submissions: Submission[];
  doubts: Doubt[];
  bookings: MentoringBooking[];
  /** API mode: when each mentor is already booked, with no names (from the public data). The demo reads `bookings`. */
  mentorBusy?: { mentorId: string; start: string; durationMin: number }[];
  tickets: SupportTicket[];
  sessionFeedback: SessionFeedback[];
  announcements: Announcement[];
  settings: SiteSettings;
  siteContent: SiteContent;
  templates: NotificationTemplate[];
  rolePermissions: Record<Role, string[]>;
  notifications: AppNotification[];
  leads: Lead[];
  mailbox: MailMessage[];
  tokens: AuthToken[];
  audit: AuditEntry[];
  counters: { order: number; invoice: number };
}
