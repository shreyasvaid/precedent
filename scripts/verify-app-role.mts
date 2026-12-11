// Proves the app's database role is least-privilege. Connects AS the app role
// and, inside a transaction that's always rolled back, checks that it can work
// normally but can't change or remove audit history or its protections.
// Usage: npx tsx scripts/verify-app-role.mts [connection string, default DATABASE_URL]
import { config } from "dotenv";
import { Pool } from "@neondatabase/serverless";

config({ path: ".env.local", quiet: true });
const url = process.argv[2] ?? process.env.DATABASE_URL;
const pool = new Pool({ connectionString: url });
const db = await pool.connect();
let failed = false;
const ok = (cond: boolean, label: string) => {
  console.log(`${cond ? "ok" : "FAIL"}: ${label}`);
  if (!cond) failed = true;
};
async function denied(sql: string): Promise<boolean> {
  await db.query("SAVEPOINT s");
  try {
    await db.query(sql);
    return false;
  } catch (err) {
    // Only a privilege error counts: the append-only triggers would also reject
    // these statements, which would hide a missing REVOKE.
    return /permission denied|must be owner/i.test((err as Error).message);
  } finally {
    await db.query("ROLLBACK TO SAVEPOINT s");
  }
}
try {
  const { rows: who } = await db.query("SELECT current_user AS u");
  ok(who[0].u === "precedent_app", `connected as the app role (${who[0].u})`);
  await db.query("BEGIN");
  const { rows } = await db.query("INSERT INTO audit_events (type, payload) VALUES ('role_test', '{}') RETURNING id, hash");
  ok(Boolean(rows[0].hash), "can append to the audit log (and the hash chain fills in)");
  ok((await db.query("SELECT count(*) FROM assets")).rows.length === 1, "can read app tables");
  ok(await denied(`UPDATE audit_events SET type = 'x' WHERE id = ${rows[0].id}`), "can't UPDATE audit events");
  ok(await denied(`DELETE FROM audit_events WHERE id = ${rows[0].id}`), "can't DELETE audit events");
  ok(await denied("TRUNCATE audit_events"), "can't TRUNCATE the audit log");
  ok(await denied("ALTER TABLE audit_events DISABLE TRIGGER audit_events_append_only"), "can't disable the append-only trigger");
  ok(await denied("DROP TRIGGER audit_events_hash_chain ON audit_events"), "can't drop the hash-chain trigger");
  ok(await denied("TRUNCATE assets"), "can't TRUNCATE app tables either (only the owner can reset the demo)");
  ok(await denied("UPDATE decisions SET note = 'x'"), "can't UPDATE decisions");
  ok(await denied("DELETE FROM decisions"), "can't DELETE decisions");
  ok(await denied("ALTER TABLE decisions DISABLE TRIGGER decisions_append_only"), "can't disable the decisions trigger");
} finally {
  await db.query("ROLLBACK").catch(() => undefined);
  db.release();
  await pool.end();
}
process.exit(failed ? 1 : 0);
