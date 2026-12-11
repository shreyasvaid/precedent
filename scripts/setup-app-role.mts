// Creates (or updates) the role the app connects as: read/write on the app's
// working tables, but only INSERT and SELECT on the record of what happened
// (audit_events, decisions).
// Not being the table owner, it also can't disable or drop the audit triggers
// or TRUNCATE. Run as the owner after migrations (re-run after new tables):
//   npx tsx scripts/setup-app-role.mts            production (DATABASE_URL_OWNER, else DATABASE_URL_UNPOOLED)
//   npx tsx scripts/setup-app-role.mts --test     the test branch (DATABASE_URL_TEST)
// The role's password comes from APP_ROLE_PASSWORD (never printed).
import { config } from "dotenv";
import { Pool } from "@neondatabase/serverless";

config({ path: ".env.local", quiet: true });
const test = process.argv.includes("--test");
const ownerUrl = test ? process.env.DATABASE_URL_TEST : (process.env.DATABASE_URL_OWNER ?? process.env.DATABASE_URL_UNPOOLED);
const password = test ? process.env.APP_ROLE_PASSWORD_TEST : process.env.APP_ROLE_PASSWORD;
if (!ownerUrl || !password) {
  console.error("Needs an owner connection string and APP_ROLE_PASSWORD (or APP_ROLE_PASSWORD_TEST) in .env.local.");
  process.exit(1);
}
const ROLE = "precedent_app";
const pool = new Pool({ connectionString: ownerUrl });
const db = await pool.connect();
try {
  await db.query("BEGIN");
  const { rows } = await db.query("SELECT 1 FROM pg_roles WHERE rolname = $1", [ROLE]);
  // Identifiers can't be parameters; ROLE is a constant and the password is a
  // quoted literal built by Postgres' own quoting function.
  const { rows: lit } = await db.query("SELECT quote_literal($1) AS q", [password]);
  await db.query(`${rows.length ? "ALTER" : "CREATE"} ROLE ${ROLE} WITH LOGIN PASSWORD ${lit[0].q}`);
  const { rows: dbname } = await db.query("SELECT current_database() AS d");
  await db.query(`GRANT CONNECT ON DATABASE "${dbname[0].d}" TO ${ROLE}`);
  await db.query(`GRANT USAGE ON SCHEMA public TO ${ROLE}`);
  await db.query(`GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO ${ROLE}`);
  await db.query(`GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO ${ROLE}`);
  // Tables and sequences created later by migrations (run as this owner) get the
  // same grants automatically, so a new table doesn't break the app.
  await db.query(`ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO ${ROLE}`);
  await db.query(`ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO ${ROLE}`);
  // The record of what happened: the audit log and decisions are append and read
  // only. (Both also have append-only triggers; this is the second lock.)
  await db.query(`REVOKE UPDATE, DELETE, TRUNCATE ON audit_events, decisions FROM ${ROLE}`);
  await db.query("COMMIT");
  console.log(`Role ${ROLE} ready on the ${test ? "test branch" : "production"} database.`);
} catch (err) {
  await db.query("ROLLBACK");
  console.error("Failed:", (err as Error).message);
  process.exitCode = 1;
} finally {
  db.release();
  await pool.end();
}
