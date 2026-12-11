-- Corrects 0008's backfill: it used each old event's created_at as its chain
-- position, but events from concurrent requests can have created_at out of id
-- order, so the chain's tail was ambiguous. Re-link every event written so far
-- in id order, with strictly increasing chain positions (all earlier than any
-- event the trigger links from now on).
ALTER TABLE audit_events DISABLE TRIGGER audit_events_append_only;
--> statement-breakpoint
DO $$
DECLARE
  ev audit_events;
  last_hash text := NULL;
BEGIN
  FOR ev IN SELECT * FROM audit_events ORDER BY id LOOP
    ev.prev_hash := last_hash;
    last_hash := audit_event_hash(last_hash, ev);
    UPDATE audit_events SET prev_hash = ev.prev_hash, hash = last_hash, chained_at = clock_timestamp() WHERE id = ev.id;
  END LOOP;
END $$;
--> statement-breakpoint
ALTER TABLE audit_events ENABLE TRIGGER audit_events_append_only;
