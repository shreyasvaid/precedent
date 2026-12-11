-- Hash chain over the audit log: each event stores the hash of the event before
-- it (prev_hash) and its own hash over prev_hash plus its fields. Editing,
-- deleting or reordering any event breaks every link after it, which
-- scripts/verify-audit-chain.mts detects. Tamper-EVIDENT against the
-- application; not against the database owner, who could recompute the chain.

-- The hash of one event: prev_hash plus every field, in a fixed text form.
-- created_at is formatted in UTC so the result doesn't depend on the session time zone.
CREATE OR REPLACE FUNCTION audit_event_hash(prev text, ev audit_events) RETURNS text AS $$
  SELECT encode(sha256(convert_to(
    coalesce(prev, '') || '|' || ev.id || '|' || coalesce(ev.asset_id::text, '') || '|' ||
    coalesce(ev.actor_id::text, '') || '|' || ev.type || '|' || ev.payload::text || '|' ||
    to_char(ev.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
  'UTF8')), 'hex');
$$ LANGUAGE sql IMMUTABLE;
--> statement-breakpoint
-- Before each insert: take a lock so concurrent inserts can't both link to the
-- same previous event, then link to the most recently chained event.
CREATE OR REPLACE FUNCTION audit_events_chain() RETURNS trigger AS $$
DECLARE
  last_hash text;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('audit_events_chain'));
  SELECT hash INTO last_hash FROM audit_events WHERE hash IS NOT NULL ORDER BY chained_at DESC NULLS LAST, id DESC LIMIT 1;
  NEW.prev_hash := last_hash;
  NEW.chained_at := clock_timestamp();
  NEW.hash := audit_event_hash(last_hash, NEW);
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
-- When the event was linked into the chain (insertion order, which can differ
-- from id order when transactions commit out of order).
ALTER TABLE audit_events ADD COLUMN chained_at timestamp with time zone;
--> statement-breakpoint
-- Backfill the events written before the chain existed, in id order. The
-- append-only trigger blocks updates, so it's paused for this one migration
-- (run by the owner role, which is the only role that can do this).
ALTER TABLE audit_events DISABLE TRIGGER audit_events_append_only;
--> statement-breakpoint
DO $$
DECLARE
  ev audit_events;
  last_hash text := NULL;
BEGIN
  FOR ev IN SELECT * FROM audit_events ORDER BY id LOOP
    UPDATE audit_events SET prev_hash = last_hash, chained_at = ev.created_at WHERE id = ev.id;
    ev.prev_hash := last_hash;
    last_hash := audit_event_hash(last_hash, ev);
    UPDATE audit_events SET hash = last_hash WHERE id = ev.id;
  END LOOP;
END $$;
--> statement-breakpoint
ALTER TABLE audit_events ENABLE TRIGGER audit_events_append_only;
--> statement-breakpoint
CREATE TRIGGER audit_events_hash_chain
  BEFORE INSERT ON audit_events
  FOR EACH ROW EXECUTE FUNCTION audit_events_chain();
