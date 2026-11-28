CREATE TABLE "videos" (
	"id" text PRIMARY KEY DEFAULT gen_random_uuid()::text NOT NULL,
	"owner_type" text NOT NULL,
	"owner_id" text NOT NULL,
	"upload_id" text,
	"asset_id" text,
	"playback_id" text,
	"status" text DEFAULT 'waiting' NOT NULL,
	"duration_sec" integer,
	"file_name" text,
	"error" text,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "lessons" ADD COLUMN "file_id" text;--> statement-breakpoint
ALTER TABLE "lessons" ADD COLUMN "file_name" text;--> statement-breakpoint
CREATE UNIQUE INDEX "videos_owner_idx" ON "videos" USING btree ("owner_type","owner_id");--> statement-breakpoint
CREATE INDEX "videos_upload_idx" ON "videos" USING btree ("upload_id");--> statement-breakpoint
CREATE INDEX "videos_asset_idx" ON "videos" USING btree ("asset_id");--> statement-breakpoint
ALTER TABLE "lessons" ADD CONSTRAINT "lessons_file_id_files_id_fk" FOREIGN KEY ("file_id") REFERENCES "public"."files"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
-- Every table is locked down (see 0001_security); new tables need it too.
ALTER TABLE "videos" ENABLE ROW LEVEL SECURITY;
