// Starts the built app against the Neon "e2e" test branch instead of production,
// so end-to-end scripts never write test data into the live database.
// Usage: npm run build && npm run start:test   (then BASE_URL=http://localhost:3100 node scripts/e2e.mjs)
// Needs DATABASE_URL_TEST (and optionally DATABASE_URL_TEST_UNPOOLED) in .env.local.
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";

const env = Object.fromEntries(
  readFileSync(new URL("../.env.local", import.meta.url), "utf8")
    .split("\n")
    .map((line) => line.match(/^([A-Z_]+)=(.*)$/))
    .filter(Boolean)
    .map((m) => [m[1], m[2].replace(/\s+#.*$/, "").trim()]),
);
if (!env.DATABASE_URL_TEST) {
  console.error("DATABASE_URL_TEST is not set in .env.local (create a Neon branch for tests first).");
  process.exit(1);
}
const port = process.env.PORT ?? "3100";
console.log(`Starting the app on port ${port} against the test database branch.`);
spawn("npx", ["next", "start", "-p", port], {
  stdio: "inherit",
  // Variables set here win over .env.local, which Next only uses for unset ones.
  // The app runs as the least-privilege role when it exists on the test branch;
  // the owner connection is only for the demo reset, as in production.
  env: {
    ...process.env,
    DATABASE_URL: env.DATABASE_URL_TEST_APP ?? env.DATABASE_URL_TEST,
    DATABASE_URL_OWNER: env.DATABASE_URL_TEST,
    DATABASE_URL_UNPOOLED: env.DATABASE_URL_TEST_UNPOOLED ?? env.DATABASE_URL_TEST,
  },
});
