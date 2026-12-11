-- Decisions are append-only too: a decision is never edited or deleted (a new
-- version gets a new decision). Same trigger function as audit_events, so even
-- a bug in the app can't flip "changes requested" to "approved" after the fact.
-- (TRUNCATE, used only by the owner's demo reset, isn't affected.)
-- The rejecting function now names whichever table was hit.
CREATE OR REPLACE FUNCTION audit_events_reject_change() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION '% is append-only (% not allowed)', TG_TABLE_NAME, TG_OP;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER decisions_append_only
  BEFORE UPDATE OR DELETE ON decisions
  FOR EACH ROW EXECUTE FUNCTION audit_events_reject_change();
--> statement-breakpoint
-- The hash-chain trigger looks up the newest chained event on every insert,
-- while holding the chain lock; index it so that stays fast as the log grows.
CREATE INDEX IF NOT EXISTS audit_events_chain_tail ON audit_events (chained_at DESC NULLS LAST, id DESC);
