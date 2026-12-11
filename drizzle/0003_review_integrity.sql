-- Existing duplicate review opens (one row per page view, before this fix):
-- keep the earliest per reviewer per version, then enforce uniqueness.
DELETE FROM "review_opens" a USING "review_opens" b
  WHERE a.version_id = b.version_id AND a.reviewer_id = b.reviewer_id AND a.id > b.id;--> statement-breakpoint
CREATE UNIQUE INDEX "decisions_version_id_index" ON "decisions" USING btree ("version_id");--> statement-breakpoint
CREATE INDEX "decisions_asset_id_index" ON "decisions" USING btree ("asset_id");--> statement-breakpoint
CREATE UNIQUE INDEX "review_opens_version_id_reviewer_id_index" ON "review_opens" USING btree ("version_id","reviewer_id");