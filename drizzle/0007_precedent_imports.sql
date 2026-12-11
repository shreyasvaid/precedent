ALTER TABLE "precedents" ALTER COLUMN "source_decision_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "precedents" ALTER COLUMN "source_asset_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "precedents" ADD COLUMN "origin" text DEFAULT 'decision' NOT NULL;--> statement-breakpoint
ALTER TABLE "precedents" ADD COLUMN "import_note" text;