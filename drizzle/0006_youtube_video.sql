-- YouTube replaces Mux (decision 2026-12-12). Lessons and live sessions keep only a YouTube video id (11 characters).
-- The Mux columns and the videos table are removed by a later migration, with the Mux code.
ALTER TABLE "lessons" ADD COLUMN "youtube_id" text;--> statement-breakpoint
ALTER TABLE "live_sessions" ADD COLUMN "youtube_id" text;--> statement-breakpoint
ALTER TABLE "lessons" ADD CONSTRAINT "lessons_youtube_id_format" CHECK ("youtube_id" ~ '^[A-Za-z0-9_-]{11}$');--> statement-breakpoint
ALTER TABLE "live_sessions" ADD CONSTRAINT "live_sessions_youtube_id_format" CHECK ("youtube_id" ~ '^[A-Za-z0-9_-]{11}$');
