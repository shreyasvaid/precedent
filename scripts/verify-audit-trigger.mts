// Proves audit_events rejects UPDATE and DELETE. Runs inside a transaction that is
// always rolled back, so it leaves no rows behind. Usage: npx tsx scripts/verify-audit-trigger.mts
import { config } from "dotenv";
import { Pool } from "@neondatabase/serverless";

config({ path: ".env.local", quiet: true });
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const client = await pool.connect();

async function expectRejected(label: string, sql: string) {
  await client.query("SAVEPOINT s");
  try {
    await client.query(sql);
    console.log(`FAIL: ${label} was allowed`);
    process.exitCode = 1;
  } catch (err) {
    console.log(`ok: ${label} rejected -> ${(err as Error).message}`);
  }
  await client.query("ROLLBACK TO SAVEPOINT s");
}

try {
  await client.query("BEGIN");
  const { rows } = await client.query(
    "INSERT INTO audit_events (type, payload) VALUES ('trigger_test', '{}') RETURNING id",
  );
  console.log("ok: insert allowed");
  await expectRejected("UPDATE", `UPDATE audit_events SET type = 'x' WHERE id = ${rows[0].id}`);
  await expectRejected("DELETE", `DELETE FROM audit_events WHERE id = ${rows[0].id}`);
} finally {
  await client.query("ROLLBACK");
  client.release();
  await pool.end();
}
