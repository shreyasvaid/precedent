// Loads the demo: personas, approved-copy library, a working queue and 30 days
// of history. WIPES the target database first, so the target must be explicit:
//   npm run seed -- --test         the Neon test branch (DATABASE_URL_TEST)
//   npm run seed -- --production   the live database (owner connection)
// The live demo can also be reset with POST /api/demo/reset (DEMO_RESET_TOKEN).
import { config } from "dotenv";
config({ path: ".env.local", quiet: true });

const target = process.argv.includes("--production") ? "production" : process.argv.includes("--test") ? "test" : null;
if (!target) {
  console.error("Choose a target: npm run seed -- --test   or   npm run seed -- --production\n(The seed wipes the target database first.)");
  process.exit(1);
}
const url =
  target === "test" ? (process.env.DATABASE_URL_TEST_UNPOOLED ?? process.env.DATABASE_URL_TEST) : (process.env.DATABASE_URL_OWNER ?? process.env.DATABASE_URL);
if (!url) {
  console.error(`No connection string for the ${target} database in .env.local.`);
  process.exit(1);
}

const { connect } = await import("../src/db/client");
const { seedDemo } = await import("../src/db/demo-seed");
const started = Date.now();
const result = await seedDemo(connect(url));
console.log(`Seeded the ${target} database in ${((Date.now() - started) / 1000).toFixed(1)}s: ${result.assets} assets, ${result.precedents} precedents, ${result.auditEvents} audit events.`);
process.exit(0);
