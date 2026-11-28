/*
 * ShodhCoach database schema (Drizzle, PostgreSQL). One table per prototype collection, from src/lib/types.ts.
 * Money is integer paise. Times are timestamptz. Ids are text so the prototype's sample ids can be loaded as they are.
 * Row-level security is switched on for every table by a migration, and the browser never connects to the database.
 */
import { sql } from "drizzle-orm";
import { boolean, customType, index, integer, jsonb, numeric, pgEnum, pgTable, primaryKey, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";

const bytea = customType<{ data: Buffer }>({ dataType: () => "bytea" });
const id = () => text("id").primaryKey().default(sql`gen_random_uuid()::text`);
const at = (name: string) => timestamp(name, { withTimezone: true });
const createdAt = () => at("created_at").notNull().defaultNow();

// ---- Enums ----
export const roleEnum = pgEnum("role", ["learner", "instructor", "mentor", "ta", "support", "content_manager", "finance", "super_admin"]);
export const userStatus = pgEnum("user_status", ["active", "blocked"]);
export const courseStatus = pgEnum("course_status", ["draft", "in_review", "published", "unlisted", "archived"]);
export const courseType = pgEnum("course_type", ["self_paced", "cohort", "workshop", "hybrid"]);
export const courseLevel = pgEnum("course_level", ["beginner", "intermediate", "advanced"]);
export const lessonType = pgEnum("lesson_type", ["video", "text", "pdf", "file", "quiz", "assignment", "live", "link"]);
export const orderStatus = pgEnum("order_status", ["pending", "paid", "failed", "expired", "refunded", "partially_refunded"]);
export const sessionAccess = pgEnum("session_access", ["public", "registered", "course", "paid"]);

// ---- Identity ----
export const users = pgTable("users", {
  id: id(), email: text("email").notNull(), passwordHash: text("password_hash"), fullName: text("full_name").notNull(), mobile: text("mobile"), avatarUrl: text("avatar_url"),
  roles: roleEnum("roles").array().notNull().default(sql`ARRAY['learner']::role[]`), status: userStatus("status").notNull().default("active"),
  emailVerified: boolean("email_verified").notNull().default(false), onboarded: boolean("onboarded").notNull().default(false), policiesAccepted: boolean("policies_accepted").notNull().default(false),
  marketingOptIn: boolean("marketing_opt_in").notNull().default(false), timeZone: text("time_zone"), profile: jsonb("profile"), notifPrefs: jsonb("notif_prefs").notNull().default(sql`'{}'::jsonb`),
  deletionRequestedAt: at("deletion_requested_at"), lastLoginAt: at("last_login_at"), createdAt: createdAt(),
}, (t) => [uniqueIndex("users_email_lower_idx").on(sql`lower(${t.email})`), uniqueIndex("users_mobile_idx").on(t.mobile).where(sql`${t.mobile} is not null`)]);

export const authTokens = pgTable("auth_tokens", {
  token: text("token").primaryKey(), userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }), kind: text("kind").notNull(), expiresAt: at("expires_at").notNull(), usedAt: at("used_at"),
}, (t) => [index("auth_tokens_user_idx").on(t.userId)]);

export const sessions = pgTable("sessions", {
  id: text("id").primaryKey(), userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }), csrfToken: text("csrf_token").notNull(), userAgent: text("user_agent"), ip: text("ip"),
  createdAt: createdAt(), lastSeenAt: at("last_seen_at").notNull().defaultNow(), expiresAt: at("expires_at").notNull(),
}, (t) => [index("sessions_user_idx").on(t.userId), index("sessions_expires_idx").on(t.expiresAt)]);

export const rateLimitCounters = pgTable("rate_limit_counters", { key: text("key").primaryKey(), count: integer("count").notNull().default(0), windowStart: at("window_start").notNull().defaultNow() });
export const rolePermissions = pgTable("role_permissions", { role: roleEnum("role").notNull(), permission: text("permission").notNull() }, (t) => [primaryKey({ columns: [t.role, t.permission] })]);
export const auditLog = pgTable("audit_log", { id: id(), actorId: text("actor_id"), action: text("action").notNull(), entity: text("entity").notNull(), detail: text("detail").notNull().default(""), createdAt: createdAt() }, (t) => [index("audit_created_idx").on(t.createdAt), index("audit_actor_idx").on(t.actorId)]);

// ---- Catalogue ----
export const categories = pgTable("categories", { id: id(), slug: text("slug").notNull().unique(), name: text("name").notNull() });
export const stages = pgTable("stages", { id: integer("id").primaryKey(), slug: text("slug").notNull().unique(), title: text("title").notNull(), summary: text("summary").notNull(), outcomes: jsonb("outcomes").notNull().default(sql`'[]'::jsonb`) });

export const courses = pgTable("courses", {
  id: id(), slug: text("slug").notNull().unique(), title: text("title").notNull(), subtitle: text("subtitle").notNull().default(""), description: text("description").notNull().default(""),
  outcomes: jsonb("outcomes").notNull().default(sql`'[]'::jsonb`), audience: jsonb("audience").notNull().default(sql`'[]'::jsonb`), prerequisites: jsonb("prerequisites").notNull().default(sql`'[]'::jsonb`), faqs: jsonb("faqs").notNull().default(sql`'[]'::jsonb`),
  type: courseType("type").notNull().default("self_paced"), level: courseLevel("level").notNull().default("beginner"), language: text("language").notNull().default("English"),
  stageId: integer("stage_id").references(() => stages.id), categoryId: text("category_id").references(() => categories.id), tools: text("tools").array().notNull().default(sql`'{}'`),
  pricePaise: integer("price_paise").notNull().default(0), compareAtPaise: integer("compare_at_paise"), saleEndsAt: at("sale_ends_at"), gstRateBp: integer("gst_rate_bp").notNull().default(1800), accessDays: integer("access_days"),
  status: courseStatus("status").notNull().default("draft"), publishedAt: at("published_at"), rating: numeric("rating", { precision: 3, scale: 2 }).notNull().default("0"), ratingCount: integer("rating_count").notNull().default(0), enrolmentCount: integer("enrolment_count").notNull().default(0),
  hue: integer("hue").notNull().default(200), badges: text("badges").array().notNull().default(sql`'{}'`), cohort: jsonb("cohort"), sequential: boolean("sequential").notNull().default(false),
  seoTitle: text("seo_title"), seoDescription: text("seo_description"), reviewNote: text("review_note"), createdAt: createdAt(), updatedAt: at("updated_at").notNull().defaultNow(),
}, (t) => [index("courses_status_idx").on(t.status), index("courses_stage_idx").on(t.stageId), index("courses_title_trgm_idx").using("gin", sql`${t.title} gin_trgm_ops`)]);

export const courseInstructors = pgTable("course_instructors", { courseId: text("course_id").notNull().references(() => courses.id, { onDelete: "cascade" }), userId: text("user_id").notNull().references(() => users.id), position: integer("position").notNull().default(0) }, (t) => [primaryKey({ columns: [t.courseId, t.userId] })]);
export const sections = pgTable("sections", { id: id(), courseId: text("course_id").notNull().references(() => courses.id, { onDelete: "cascade" }), title: text("title").notNull(), position: integer("position").notNull() }, (t) => [index("sections_course_idx").on(t.courseId)]);
export const lessons = pgTable("lessons", {
  id: id(), sectionId: text("section_id").notNull().references(() => sections.id, { onDelete: "cascade" }), courseId: text("course_id").notNull().references(() => courses.id, { onDelete: "cascade" }), title: text("title").notNull(),
  type: lessonType("type").notNull(), durationMin: integer("duration_min").notNull().default(0), isPreview: boolean("is_preview").notNull().default(false), dripDays: integer("drip_days"), body: text("body"), url: text("url"),
  quizId: text("quiz_id"), assignmentId: text("assignment_id"), liveSessionId: text("live_session_id"), resourceIds: text("resource_ids").array().notNull().default(sql`'{}'`), videoName: text("video_name"), muxAssetId: text("mux_asset_id"), position: integer("position").notNull(),
  fileId: text("file_id").references(() => files.id, { onDelete: "set null" }), fileName: text("file_name"), // the PDF or file of a pdf/file lesson (4 MB, in PostgreSQL)
}, (t) => [index("lessons_section_idx").on(t.sectionId), index("lessons_course_idx").on(t.courseId)]);

export const bundles = pgTable("bundles", {
  id: id(), slug: text("slug").notNull().unique(), title: text("title").notNull(), subtitle: text("subtitle").notNull().default(""), description: text("description").notNull().default(""), type: text("type").notNull().default("journey"),
  stageId: integer("stage_id"), extras: text("extras").array().notNull().default(sql`'{}'`), pricePaise: integer("price_paise").notNull(), isLearningPath: boolean("is_learning_path").notNull().default(false),
  status: text("status").notNull().default("draft"), hue: integer("hue").notNull().default(200),
});
export const bundleCourses = pgTable("bundle_courses", { bundleId: text("bundle_id").notNull().references(() => bundles.id, { onDelete: "cascade" }), courseId: text("course_id").notNull().references(() => courses.id), position: integer("position").notNull().default(0) }, (t) => [primaryKey({ columns: [t.bundleId, t.courseId] })]);

export const instructorProfiles = pgTable("instructor_profiles", { userId: text("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }), headline: text("headline").notNull().default(""), bio: text("bio").notNull().default(""), credentials: jsonb("credentials").notNull().default(sql`'[]'::jsonb`), isLead: boolean("is_lead").notNull().default(false) });
export const testimonials = pgTable("testimonials", { id: id(), name: text("name").notNull(), roleLine: text("role_line").notNull().default(""), quote: text("quote").notNull(), courseId: text("course_id"), featured: boolean("featured").notNull().default(false), consent: boolean("consent").notNull().default(false) });
export const helpArticles = pgTable("help_articles", { id: id(), slug: text("slug").notNull().unique(), category: text("category").notNull(), title: text("title").notNull(), body: text("body").notNull(), helpful: integer("helpful").notNull().default(0) });

export const files = pgTable("files", { id: id(), name: text("name").notNull(), mime: text("mime").notNull(), sizeBytes: integer("size_bytes").notNull(), data: bytea("data").notNull(), ownerId: text("owner_id"), createdAt: createdAt() });
export const resources = pgTable("resources", {
  id: id(), title: text("title").notNull(), description: text("description").notNull(), kind: text("kind").notNull(), stageId: integer("stage_id"), discipline: text("discipline").notNull().default("Any"), access: text("access").notNull().default("registered"),
  courseId: text("course_id").references(() => courses.id), sizeKb: integer("size_kb").notNull().default(0), format: text("format").notNull().default("PDF"), downloads: integer("downloads").notNull().default(0), fileId: text("file_id").references(() => files.id),
});

// ---- Learning ----
export const enrolments = pgTable("enrolments", {
  id: id(), userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }), courseId: text("course_id").notNull().references(() => courses.id), source: text("source").notNull(), orderId: text("order_id"),
  startsAt: at("starts_at").notNull().defaultNow(), expiresAt: at("expires_at"), status: text("status").notNull().default("active"), completedAt: at("completed_at"),
}, (t) => [index("enrolments_user_idx").on(t.userId), index("enrolments_course_idx").on(t.courseId), uniqueIndex("enrolments_one_active_idx").on(t.userId, t.courseId, t.source).where(sql`${t.status} = 'active'`)]);

export const lessonProgress = pgTable("lesson_progress", {
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }), lessonId: text("lesson_id").notNull().references(() => lessons.id, { onDelete: "cascade" }), courseId: text("course_id").notNull(),
  status: text("status").notNull(), positionSec: integer("position_sec").notNull().default(0), completedAt: at("completed_at"),
}, (t) => [primaryKey({ columns: [t.userId, t.lessonId] }), index("progress_course_idx").on(t.userId, t.courseId)]);

export const quizzes = pgTable("quizzes", { id: id(), courseId: text("course_id").notNull().references(() => courses.id, { onDelete: "cascade" }), lessonId: text("lesson_id").notNull(), title: text("title").notNull(), passPct: integer("pass_pct").notNull().default(60), questions: jsonb("questions").notNull().default(sql`'[]'::jsonb`) });
export const quizAttempts = pgTable("quiz_attempts", { id: id(), userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }), quizId: text("quiz_id").notNull().references(() => quizzes.id, { onDelete: "cascade" }), courseId: text("course_id").notNull(), answers: jsonb("answers").notNull(), scorePct: integer("score_pct").notNull(), passed: boolean("passed").notNull(), createdAt: createdAt() }, (t) => [index("attempts_user_quiz_idx").on(t.userId, t.quizId)]);
export const assignments = pgTable("assignments", { id: id(), courseId: text("course_id").notNull().references(() => courses.id, { onDelete: "cascade" }), lessonId: text("lesson_id").notNull(), title: text("title").notNull(), brief: text("brief").notNull(), rubric: jsonb("rubric").notNull().default(sql`'[]'::jsonb`), maxMb: integer("max_mb").notNull().default(10) });
export const submissions = pgTable("submissions", {
  id: id(), assignmentId: text("assignment_id").notNull().references(() => assignments.id, { onDelete: "cascade" }), courseId: text("course_id").notNull(), userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  text: text("text").notNull(), fileId: text("file_id").references(() => files.id), fileName: text("file_name"), status: text("status").notNull().default("submitted"), grade: integer("grade"), feedback: text("feedback"), submittedAt: at("submitted_at").notNull().defaultNow(), gradedAt: at("graded_at"),
}, (t) => [uniqueIndex("submissions_one_per_learner_idx").on(t.assignmentId, t.userId), index("submissions_status_idx").on(t.status)]);
export const reviews = pgTable("reviews", {
  id: id(), courseId: text("course_id").notNull().references(() => courses.id, { onDelete: "cascade" }), userId: text("user_id").references(() => users.id, { onDelete: "set null" }), authorName: text("author_name").notNull(),
  rating: integer("rating").notNull(), text: text("text").notNull(), reply: jsonb("reply"), status: text("status").notNull().default("visible"), createdAt: createdAt(),
}, (t) => [uniqueIndex("reviews_one_per_learner_idx").on(t.courseId, t.userId).where(sql`${t.userId} is not null`)]);
export const certificates = pgTable("certificates", {
  id: id(), certificateNo: text("certificate_no").notNull().unique(), userId: text("user_id").notNull().references(() => users.id), courseId: text("course_id").references(() => courses.id), bundleId: text("bundle_id").references(() => bundles.id),
  recipientName: text("recipient_name").notNull(), title: text("title").notNull(), hours: numeric("hours", { precision: 6, scale: 1 }).notNull(), type: text("type").notNull(), issuedAt: at("issued_at").notNull().defaultNow(), status: text("status").notNull().default("valid"), revokedReason: text("revoked_reason"), nameCorrection: jsonb("name_correction"),
}, (t) => [uniqueIndex("certificates_one_per_course_idx").on(t.userId, t.courseId).where(sql`${t.courseId} is not null and ${t.status} = 'valid'`)]);
export const announcements = pgTable("announcements", { id: id(), courseId: text("course_id").notNull().references(() => courses.id, { onDelete: "cascade" }), authorId: text("author_id").notNull(), title: text("title").notNull(), body: text("body").notNull(), createdAt: createdAt() });

// ---- Commerce ----
export const counters = pgTable("counters", { name: text("name").primaryKey(), value: integer("value").notNull().default(0) }); // gapless order and invoice numbers, updated inside the order transaction
export const orders = pgTable("orders", {
  id: id(), orderNo: text("order_no").notNull().unique(), userId: text("user_id").notNull().references(() => users.id), subtotalPaise: integer("subtotal_paise").notNull(), discountPaise: integer("discount_paise").notNull().default(0), totalPaise: integer("total_paise").notNull(),
  couponCode: text("coupon_code"), status: orderStatus("status").notNull().default("pending"), billing: jsonb("billing").notNull(), method: text("method"), paymentRef: text("payment_ref"), invoiceNo: text("invoice_no").unique(), failureReason: text("failure_reason"),
  refundedPaise: integer("refunded_paise").notNull().default(0), createdAt: createdAt(), paidAt: at("paid_at"), expiresAt: at("expires_at"),
  seller: jsonb("seller"), // the seller's tax details when the invoice was issued, so a later settings change never alters an issued invoice
  kind: text("kind").notNull().default("checkout"), // checkout, renewal, offline, free
}, (t) => [index("orders_user_idx").on(t.userId), index("orders_status_idx").on(t.status), index("orders_created_idx").on(t.createdAt), index("orders_pending_expiry_idx").on(t.expiresAt).where(sql`${t.status} = 'pending'`)]);
export const orderItems = pgTable("order_items", { id: id(), orderId: text("order_id").notNull().references(() => orders.id, { onDelete: "cascade" }), type: text("type").notNull(), refId: text("ref_id").notNull(), title: text("title").notNull(), billing: text("billing"), unitPaise: integer("unit_paise").notNull(), discountPaise: integer("discount_paise").notNull().default(0), totalPaise: integer("total_paise").notNull(), gstRateBp: integer("gst_rate_bp").notNull().default(1800) }, (t) => [index("order_items_order_idx").on(t.orderId)]);
export const payments = pgTable("payments", { id: id(), orderId: text("order_id").notNull().references(() => orders.id), provider: text("provider").notNull(), providerOrderId: text("provider_order_id"), providerPaymentId: text("provider_payment_id").unique(), status: text("status").notNull(), amountPaise: integer("amount_paise").notNull(), method: text("method"), raw: jsonb("raw"), createdAt: createdAt() }, (t) => [index("payments_order_idx").on(t.orderId), index("payments_provider_order_idx").on(t.providerOrderId)]);
export const webhookEvents = pgTable("webhook_events", { id: text("id").primaryKey(), provider: text("provider").notNull(), type: text("type").notNull(), payload: jsonb("payload").notNull(), processedAt: at("processed_at"), createdAt: createdAt() }); // primary key = the provider's event id, so a repeated webhook is ignored
export const coupons = pgTable("coupons", {
  id: id(), code: text("code").notNull().unique(), type: text("type").notNull(), value: integer("value").notNull(), maxDiscountPaise: integer("max_discount_paise"), minOrderPaise: integer("min_order_paise"), startsAt: at("starts_at").notNull(), endsAt: at("ends_at").notNull(),
  usageLimit: integer("usage_limit"), perUserLimit: integer("per_user_limit"), used: integer("used").notNull().default(0), firstPurchaseOnly: boolean("first_purchase_only").notNull().default(false), active: boolean("active").notNull().default(true),
});
export const couponRedemptions = pgTable("coupon_redemptions", { id: id(), couponId: text("coupon_id").notNull().references(() => coupons.id), userId: text("user_id").notNull().references(() => users.id), orderId: text("order_id").notNull().unique().references(() => orders.id), createdAt: createdAt() });
export const refunds = pgTable("refunds", { id: id(), orderId: text("order_id").notNull().references(() => orders.id), userId: text("user_id").notNull().references(() => users.id), amountPaise: integer("amount_paise").notNull(), itemIds: text("item_ids").array().notNull(), reason: text("reason").notNull(), status: text("status").notNull().default("requested"), creditNoteNo: text("credit_note_no").unique(), note: text("note"), createdAt: createdAt(), decidedAt: at("decided_at"), deciderId: text("decider_id"), providerRefundId: text("provider_refund_id"), gatewayStatus: text("gateway_status") }, (t) => [index("refunds_status_idx").on(t.status), index("refunds_order_idx").on(t.orderId)]);
export const plans = pgTable("plans", { id: id(), code: text("code").notNull().unique(), name: text("name").notNull(), tagline: text("tagline").notNull().default(""), monthlyPaise: integer("monthly_paise").notNull(), annualPaise: integer("annual_paise").notNull(), features: jsonb("features").notNull().default(sql`'[]'::jsonb`), highlight: boolean("highlight").notNull().default(false), includesAllCourses: boolean("includes_all_courses").notNull().default(true), liveAccess: boolean("live_access").notNull().default(false), discountPct: integer("discount_pct").notNull().default(0) });
export const subscriptions = pgTable("subscriptions", { id: id(), userId: text("user_id").notNull().references(() => users.id), planId: text("plan_id").notNull().references(() => plans.id), billing: text("billing").notNull(), status: text("status").notNull(), startedAt: at("started_at").notNull().defaultNow(), currentPeriodEnd: at("current_period_end").notNull(), cancelAtPeriodEnd: boolean("cancel_at_period_end").notNull().default(false), orderId: text("order_id"), providerSubscriptionId: text("provider_subscription_id") }, (t) => [uniqueIndex("subscriptions_one_per_user_idx").on(t.userId)]);

// ---- Live sessions, mentoring and support ----
export const liveSessions = pgTable("live_sessions", {
  id: id(), slug: text("slug").notNull().unique(), title: text("title").notNull(), description: text("description").notNull().default(""), type: text("type").notNull(), startsAt: at("starts_at").notNull(), durationMin: integer("duration_min").notNull(), hostIds: text("host_ids").array().notNull().default(sql`'{}'`),
  capacity: integer("capacity"), registered: integer("registered").notNull().default(0), access: sessionAccess("access").notNull().default("public"), courseId: text("course_id"), stageId: integer("stage_id"), pricePaise: integer("price_paise"), joinUrl: text("join_url").notNull().default(""),
  status: text("status").notNull().default("scheduled"), recordingAvailable: boolean("recording_available").notNull().default(false), materials: jsonb("materials").notNull().default(sql`'[]'::jsonb`),
}, (t) => [index("live_sessions_starts_idx").on(t.startsAt)]);
export const sessionRegistrations = pgTable("session_registrations", { id: id(), sessionId: text("session_id").notNull().references(() => liveSessions.id, { onDelete: "cascade" }), userId: text("user_id").references(() => users.id, { onDelete: "set null" }), name: text("name").notNull(), email: text("email").notNull(), status: text("status").notNull(), createdAt: createdAt() }, (t) => [index("registrations_session_idx").on(t.sessionId), uniqueIndex("registrations_one_active_idx").on(t.sessionId, sql`lower(${t.email})`).where(sql`${t.status} <> 'cancelled'`)]);
export const sessionFeedback = pgTable("session_feedback", { id: id(), sessionId: text("session_id").notNull().references(() => liveSessions.id, { onDelete: "cascade" }), userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }), rating: integer("rating").notNull(), comment: text("comment").notNull().default(""), createdAt: createdAt() }, (t) => [uniqueIndex("feedback_one_per_learner_idx").on(t.sessionId, t.userId)]);
export const mentors = pgTable("mentors", { userId: text("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }), headline: text("headline").notNull().default(""), bio: text("bio").notNull().default(""), expertise: text("expertise").array().notNull().default(sql`'{}'`), tools: text("tools").array().notNull().default(sql`'{}'`), languages: text("languages").array().notNull().default(sql`'{English}'`), price30Paise: integer("price30_paise").notNull(), price60Paise: integer("price60_paise").notNull(), rating: numeric("rating", { precision: 3, scale: 2 }).notNull().default("0"), ratingCount: integer("rating_count").notNull().default(0), weekly: jsonb("weekly").notNull().default(sql`'[]'::jsonb`), bufferMin: integer("buffer_min").notNull().default(15), maxPerDay: integer("max_per_day").notNull().default(4), meetingUrl: text("meeting_url").notNull().default("") });
export const bookings = pgTable("bookings", {
  id: id(), mentorId: text("mentor_id").notNull().references(() => users.id), userId: text("user_id").notNull().references(() => users.id), startsAt: at("starts_at").notNull(), durationMin: integer("duration_min").notNull(), agenda: text("agenda").notNull(), attachments: text("attachments").array().notNull().default(sql`'{}'`), fileIds: text("file_ids").array().notNull().default(sql`'{}'`), // file_ids[i] holds attachments[i], or "" when no file is stored
  pricePaise: integer("price_paise").notNull(), paidWith: text("paid_with").notNull(), orderId: text("order_id"), status: text("status").notNull(), meetingUrl: text("meeting_url").notNull().default(""), notes: text("notes"), actionItems: jsonb("action_items").notNull().default(sql`'[]'::jsonb`), rescheduledCount: integer("rescheduled_count").notNull().default(0), createdAt: createdAt(), cancelledAt: at("cancelled_at"),
}, (t) => [index("bookings_mentor_starts_idx").on(t.mentorId, t.startsAt), index("bookings_user_idx").on(t.userId)]);
export const doubts = pgTable("doubts", { id: id(), userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }), courseId: text("course_id"), lessonId: text("lesson_id"), title: text("title"), category: text("category"), text: text("text").notNull(), attachments: text("attachments").array().notNull().default(sql`'{}'`), fileIds: text("file_ids").array().notNull().default(sql`'{}'`), status: text("status").notNull().default("open"), rating: text("rating"), assigneeId: text("assignee_id"), escalated: boolean("escalated").notNull().default(false), createdAt: createdAt(), dueAt: at("due_at") }, (t) => [index("doubts_status_idx").on(t.status, t.createdAt), index("doubts_user_idx").on(t.userId), index("doubts_due_idx").on(t.dueAt).where(sql`${t.status} in ('open', 'in_progress', 'reopened') and not ${t.escalated}`)]);
export const doubtReplies = pgTable("doubt_replies", { id: id(), doubtId: text("doubt_id").notNull().references(() => doubts.id, { onDelete: "cascade" }), authorId: text("author_id").notNull(), authorName: text("author_name").notNull(), role: text("role").notNull(), text: text("text").notNull(), createdAt: createdAt() }, (t) => [index("doubt_replies_doubt_idx").on(t.doubtId)]);
export const tickets = pgTable("tickets", { id: id(), ticketNo: text("ticket_no").notNull().unique(), userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }), category: text("category").notNull(), priority: text("priority").notNull().default("normal"), subject: text("subject").notNull(), status: text("status").notNull().default("open"), assigneeId: text("assignee_id"), createdAt: createdAt(), updatedAt: at("updated_at").notNull().defaultNow() }, (t) => [index("tickets_status_idx").on(t.status), index("tickets_user_idx").on(t.userId)]);
export const ticketMessages = pgTable("ticket_messages", { id: id(), ticketId: text("ticket_id").notNull().references(() => tickets.id, { onDelete: "cascade" }), authorId: text("author_id").notNull(), authorName: text("author_name").notNull(), role: text("role").notNull(), internal: boolean("internal").notNull().default(false), text: text("text").notNull(), createdAt: createdAt() }, (t) => [index("ticket_messages_ticket_idx").on(t.ticketId)]);
export const leads = pgTable("leads", { id: id(), type: text("type").notNull(), name: text("name"), email: text("email").notNull(), institution: text("institution"), message: text("message"), status: text("status").notNull().default("new"), note: text("note"), createdAt: createdAt() }, (t) => [index("leads_type_idx").on(t.type)]);

// ---- Platform ----
export const notifications = pgTable("notifications", { id: id(), userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }), category: text("category").notNull(), title: text("title").notNull(), body: text("body").notNull(), href: text("href"), read: boolean("read").notNull().default(false), createdAt: createdAt() }, (t) => [index("notifications_user_idx").on(t.userId, t.createdAt)]);
export const notificationTemplates = pgTable("notification_templates", { id: id(), key: text("key").notNull().unique(), name: text("name").notNull(), channels: text("channels").array().notNull(), subject: text("subject").notNull(), body: text("body").notNull(), enabled: boolean("enabled").notNull().default(true) });
export const emailLog = pgTable("email_log", { id: id(), toAddress: text("to_address").notNull(), subject: text("subject").notNull(), template: text("template"), channel: text("channel").notNull().default("email"), status: text("status").notNull(), providerId: text("provider_id"), error: text("error"), createdAt: createdAt() }, (t) => [index("email_log_created_idx").on(t.createdAt)]);
export const jobs = pgTable("jobs", { id: id(), kind: text("kind").notNull(), payload: jsonb("payload").notNull().default(sql`'{}'::jsonb`), runAt: at("run_at").notNull().defaultNow(), attempts: integer("attempts").notNull().default(0), lockedUntil: at("locked_until"), status: text("status").notNull().default("queued"), lastError: text("last_error"), createdAt: createdAt() }, (t) => [index("jobs_due_idx").on(t.status, t.runAt)]); // claimed with FOR UPDATE SKIP LOCKED
/** One row per reminder sent (session or booking, which reminder, for which start time). Inserting first is what makes a reminder go out once, however often the job runs. */
export const remindersSent = pgTable("reminders_sent", { key: text("key").primaryKey(), createdAt: createdAt() });
export const schedules = pgTable("schedules", { name: text("name").primaryKey(), kind: text("kind").notNull(), everySeconds: integer("every_seconds").notNull(), nextRunAt: at("next_run_at").notNull().defaultNow(), enabled: boolean("enabled").notNull().default(true) });
/**
 * Videos on Mux: one current video per lesson or live-session recording (`owner_type` lesson or session). The browser uploads
 * straight to Mux; the webhook (or a status check) fills in the asset and the signed playback id. Playback ids are never public.
 */
export const videos = pgTable("videos", {
  id: id(), ownerType: text("owner_type").notNull(), ownerId: text("owner_id").notNull(), uploadId: text("upload_id"), assetId: text("asset_id"), playbackId: text("playback_id"),
  status: text("status").notNull().default("waiting"), durationSec: integer("duration_sec"), fileName: text("file_name"), error: text("error"), createdBy: text("created_by"), createdAt: createdAt(), updatedAt: at("updated_at").notNull().defaultNow(),
}, (t) => [uniqueIndex("videos_owner_idx").on(t.ownerType, t.ownerId), index("videos_upload_idx").on(t.uploadId), index("videos_asset_idx").on(t.assetId)]);
export const appSettings = pgTable("app_settings", { key: text("key").primaryKey(), value: jsonb("value").notNull(), updatedAt: at("updated_at").notNull().defaultNow() }); // keys: settings, site_content
