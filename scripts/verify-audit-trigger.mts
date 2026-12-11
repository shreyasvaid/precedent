// Proves the audit log's protections against a real database, inside a
// transaction that is always rolled back (no rows are left behind):
//  1. UPDATE and DELETE are rejected by a trigger.
//  2. New events are linked into the hash chain (each points at the one before).
//  3. Even if the owner bypasses the triggers and edits an event, its stored
//     hash no longer matches its contents, so the edit is detectable.
// Usage: npx tsx scripts/verify-audit-trigger.mts   (needs an owner connection
// for step 3: uses DATABASE_URL_OWNER if set, else DATABASE_URL)
import { config } from "dotenv";
import { Pool } from "@neondatabase/serverless";

config({ path: ".env.local", quiet: true });
const pool = new Pool({ connectionString: process.env.DATABASE_URL_OWNER ?? process.env.DATABASE_URL });
const client = await pool.connect();
let failed = false;
const ok = (cond: boolean, label: string) => {
  console.log(`${cond ? "ok" : "FAIL"}: ${label}`);
  if (!cond) failed = true;
};

async function rejected(sql: string): Promise<string | null> {
  await client.query("SAVEPOINT s");
  try {
    await client.query(sql);
    return null;
  } catch (err) {
    return (err as Error).message;
  } finally {
    await client.query("ROLLBACK TO SAVEPOINT s");
  }
}

try {
  await client.query("BEGIN");
  const ids: number[] = [];
  for (const n of [1, 2, 3]) {
    const { rows } = await client.query("INSERT INTO audit_events (type, payload) VALUES ('trigger_test', $1) RETURNING id", [{ n }]);
    ids.push(rows[0].id);
  }
  const { rows: chain } = await client.query("SELECT id, prev_hash, hash FROM audit_events WHERE id = ANY($1::int[]) ORDER BY id", [ids]);
  ok(chain.every((r) => r.hash), "new events get a hash");
  ok(chain[1].prev_hash === chain[0].hash && chain[2].prev_hash === chain[1].hash, "each new event links to the one before it");

  ok((await rejected(`UPDATE audit_events SET type = 'x' WHERE id = ${ids[1]}`))?.includes("append-only") ?? false, "UPDATE is rejected");
  ok((await rejected(`DELETE FROM audit_events WHERE id = ${ids[1]}`))?.includes("append-only") ?? false, "DELETE is rejected");

  // The owner can bypass triggers. The chain still exposes the edit.
  await client.query("SAVEPOINT tamper");
  await client.query("ALTER TABLE audit_events DISABLE TRIGGER audit_events_append_only");
  await client.query(`UPDATE audit_events SET payload = '{"n": 999}' WHERE id = ${ids[1]}`);
  const { rows: check } = await client.query(`SELECT hash = audit_event_hash(prev_hash, a) AS intact FROM audit_events a WHERE id = ${ids[1]}`);
  ok(check[0].intact === false, "an owner's edit that bypasses the trigger is detectable (hash no longer matches)");
  await client.query("ROLLBACK TO SAVEPOINT tamper");
} finally {
  await client.query("ROLLBACK");
  client.release();
  await pool.end();
}
process.exit(failed ? 1 : 0);
