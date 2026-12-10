ALTER TABLE "users" ADD COLUMN "title" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "affiliate_partners" text[];--> statement-breakpoint
ALTER TABLE "versions" ADD COLUMN "submitted_at" timestamp with time zone;