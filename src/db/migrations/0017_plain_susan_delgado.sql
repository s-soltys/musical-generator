ALTER TABLE "song_clips" ADD COLUMN "start_seconds" integer;--> statement-breakpoint
ALTER TABLE "song_clips" ADD COLUMN "duration_seconds" integer;--> statement-breakpoint
ALTER TABLE "song_clips" ADD COLUMN "transition" text;--> statement-breakpoint
ALTER TABLE "song_clips" ADD COLUMN "selected_video_id" uuid;--> statement-breakpoint
ALTER TABLE "song_clips" ADD COLUMN "selected_image_id" uuid;