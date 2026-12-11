ALTER TABLE "assets" ADD COLUMN "launch_date" date;--> statement-breakpoint
ALTER TABLE "assets" ADD COLUMN "claimed_by" integer;--> statement-breakpoint
ALTER TABLE "assets" ADD COLUMN "claimed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "assets" ADD CONSTRAINT "assets_claimed_by_users_id_fk" FOREIGN KEY ("claimed_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;