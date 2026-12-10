// npm run seed: creates the demo personas if they don't exist yet.
// The full demo seed (assets, precedents, history) is added in M6.
import { config } from "dotenv";
config({ path: ".env.local", quiet: true });

const { getDb } = await import("../src/db/client");
const { users } = await import("../src/db/schema");
const { DEMO_USERS } = await import("../src/db/demo-users");

const db = getDb();
const existing = await db.select({ name: users.name }).from(users);
const have = new Set(existing.map((u) => u.name));
const missing = DEMO_USERS.filter((u) => !have.has(u.name)).map((u) => ({
  ...u,
  affiliatePartners: u.affiliatePartners ? [...u.affiliatePartners] : null,
}));
if (missing.length) await db.insert(users).values(missing);
console.log(`users: ${existing.length} existing, ${missing.length} added`);
process.exit(0);
