-- chained_at was added by the custom migration 0008 (audit hash chain); this
-- migration only brings drizzle-kit's schema snapshot in line with it.
ALTER TABLE "audit_events" ADD COLUMN IF NOT EXISTS "chained_at" timestamp with time zone;
