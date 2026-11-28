CREATE TABLE "reminders_sent" (
	"key" text PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "bookings" ADD COLUMN "file_ids" text[] DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE "doubts" ADD COLUMN "file_ids" text[] DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE "doubts" ADD COLUMN "due_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "mentors" ADD COLUMN "meeting_url" text DEFAULT '' NOT NULL;--> statement-breakpoint
CREATE INDEX "doubts_due_idx" ON "doubts" USING btree ("due_at") WHERE "doubts"."status" in ('open', 'in_progress', 'reopened') and not "doubts"."escalated";--> statement-breakpoint
-- Every table is locked down (see 0001_security); new tables need it too.
ALTER TABLE "reminders_sent" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
-- Doubts asked before deadlines were stored get the longest answer target (48 hours) from when they were asked.
UPDATE "doubts" SET "due_at" = "created_at" + interval '48 hours' WHERE "due_at" IS NULL;--> statement-breakpoint
-- Ticket numbers carry on after any tickets already in the database.
UPDATE counters SET value = greatest(value, (SELECT coalesce(max(substring(ticket_no from 4)::int), 0) FROM tickets WHERE ticket_no ~ '^TK-[0-9]+$')) WHERE name = 'ticket';--> statement-breakpoint
-- Session and booking reminders (24 h and 1 h before) and the doubt answer-deadline check, every 15 minutes in every environment.
INSERT INTO schedules (name, kind, every_seconds) VALUES ('session-reminders', 'sessions.remind', 900), ('doubt-sla', 'doubts.sla', 900) ON CONFLICT (name) DO NOTHING;
