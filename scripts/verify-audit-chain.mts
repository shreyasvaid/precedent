// Verifies the audit log's hash chain by following its links: every event's
// hash must match its contents and the hash it points back to; the chain must
// start once, never fork, and reach every event. Any edit, deletion or
// insertion out of band shows up as a broken link.
// Usage: npx tsx scripts/verify-audit-chain.mts
import { config } from "dotenv";
import { Pool } from "@neondatabase/serverless";

config({ path: ".env.local", quiet: true });
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const { rows } = await pool.query<{ id: number; prev_hash: string | null; hash: string | null; recomputed: string }>(
  `SELECT id, prev_hash, hash, audit_event_hash(prev_hash, a) AS recomputed FROM audit_events a`,
);
await pool.end();

const problems: string[] = [];
// 1. Each event's stored hash matches its contents and its link.
for (const r of rows) if (r.hash !== r.recomputed) problems.push(`event ${r.id}: contents don't match its hash (edited?)`);
// 2. Follow the links from the single start.
const byPrev = new Map<string, typeof rows>();
for (const r of rows) {
  const key = r.prev_hash ?? "START";
  byPrev.set(key, [...(byPrev.get(key) ?? []), r]);
}
for (const [key, list] of byPrev) if (list.length > 1) problems.push(`${list.length} events link to the same predecessor (${key === "START" ? "chain start" : key.slice(0, 12)}): fork`);
let visited = 0;
for (let cur = byPrev.get("START")?.[0]; cur; cur = cur.hash ? byPrev.get(cur.hash)?.[0] : undefined) visited++;
if (rows.length && visited !== rows.length) problems.push(`the chain reaches ${visited} of ${rows.length} events (a link is missing: deleted or inserted out of band?)`);

for (const p of problems.slice(0, 10)) console.log("BROKEN " + p);
console.log(problems.length === 0 ? `OK: ${rows.length} events, chain intact` : `${problems.length} problem(s) in ${rows.length} events`);
process.exit(problems.length === 0 ? 0 : 1);
