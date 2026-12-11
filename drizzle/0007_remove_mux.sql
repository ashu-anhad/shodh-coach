-- Mux is removed (decision 2026-12-12): videos are YouTube links (lessons.youtube_id, live_sessions.youtube_id, 0006).
-- The four Mux videos on production were one lesson of "SPSS for Researchers" and three of the archived "PLSM Overview";
-- their YouTube links are pasted again in the studio. Queued Mux deletions are dropped (the Mux account is closed by hand).
DROP TABLE "videos" CASCADE;--> statement-breakpoint
ALTER TABLE "lessons" DROP COLUMN "video_name";--> statement-breakpoint
ALTER TABLE "lessons" DROP COLUMN "mux_asset_id";--> statement-breakpoint
DELETE FROM "jobs" WHERE "kind" = 'video.delete';
