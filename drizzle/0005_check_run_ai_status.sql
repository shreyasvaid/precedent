ALTER TABLE "check_runs" ADD COLUMN "error" text;--> statement-breakpoint
ALTER TABLE "check_runs" ADD COLUMN "started_at" timestamp with time zone;