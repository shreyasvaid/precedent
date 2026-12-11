# Development guide

Everything needed to run, test and evaluate your own copy. Graders don't need any of this: the live app at https://precedent-mu.vercel.app is fully set up.

## Run locally

Requires Node 22+ (the Neon driver uses the global `WebSocket`) and a Postgres database (Neon recommended).

Create `.env.local`:

| Variable | Used today? | Purpose |
|---|---|---|
| `DATABASE_URL` | yes | The app's connection: the least-privilege `precedent_app` role, pooled |
| `DATABASE_URL_OWNER` | yes | The owner's connection, used only by the seed and the demo reset |
| `DATABASE_URL_UNPOOLED` | yes | The owner's direct connection, for migrations |
| `APP_ROLE_PASSWORD` | for setup | Password `scripts/setup-app-role.mts` gives the app role |
| `DATABASE_URL_TEST`, `DATABASE_URL_TEST_UNPOOLED`, `DATABASE_URL_TEST_APP`, `APP_ROLE_PASSWORD_TEST` | for tests | The Neon test branch (owner, owner direct, app role) |
| `SESSION_SECRET` | yes, required | Signs the persona cookie (`openssl rand -hex 32`) |
| `MAX_CONTENT_CHARS` | yes | Pasted content cap (default 8000) |
| `DEMO_RESET_TOKEN` | yes | Bearer token for `POST /api/demo/reset` |
| `CRON_SECRET` | production | Sent by Vercel Schedules to the same route for the nightly reset (`vercel.json`, 10:00 UTC) |
| `GEMINI_API_KEY` | yes (for the AI pass) | Google AI Studio key, free tier, no billing linked. Without it the AI pass is skipped |
| `GEMINI_MODEL` | optional | Default `gemini-3.5-flash-lite` |
| `LLM_ENABLED`, `LLM_TIMEOUT_MS`, `LLM_MIN_CONFIDENCE` | optional | Kill switch (default on), timeout (10000 ms), confidence threshold (0.6) |
| `RATE_LIMIT_PER_MIN`, `LLM_GLOBAL_PER_MIN`, `LLM_DAILY_BUDGET` | optional | AI call limits: per IP per minute (5), all callers per minute (10), per day (200) |
| `MAX_IMAGE_BYTES` | optional | Image upload cap (1000000) |

```bash
npm install
npm run db:migrate                     # as the owner: tables, audit triggers, hash chain
npx tsx scripts/setup-app-role.mts     # the least-privilege role the app connects as (re-run after new tables)
npm run seed -- --production           # WIPES the database and loads the demo (or --test for the test branch)
npm run dev
```

**npm scripts:** `dev`, `build`, `start`, `start:test` (the built app against the test branch), `lint`, `typecheck` (`next typegen && tsc --noEmit`), `test` (vitest), `db:generate`, `db:migrate`, `seed` (needs `--test` or `--production`).

**Reset the live demo:** `curl -X POST -H "Authorization: Bearer $DEMO_RESET_TOKEN" https://<host>/api/demo/reset`. It also runs nightly at 10:00 UTC through Vercel Schedules (`vercel.json`), which calls the same route with `CRON_SECRET`.

**End-to-end scripts.** They drive the real HTML forms and server actions without JavaScript and **write test assets and precedents into the server's database**, so run them against a test database, never production. With a Neon test branch in `DATABASE_URL_TEST` (and `DATABASE_URL_TEST_UNPOOLED`) in `.env.local`, `npm run start:test` starts the built app against it:

```bash
npm run build
# AI off: the workflow suites make no model calls, and approval isn't held for an AI pass no browser started
LLM_ENABLED=false PORT=3100 npm run start:test
BASE_URL=http://localhost:3100 node scripts/e2e-m6.mjs         # RESETS the test DB to the demo: reset auth, seeded queue, library, import, CSV
BASE_URL=http://localhost:3100 node scripts/e2e.mjs            # submitter flow, access control
BASE_URL=http://localhost:3100 node scripts/e2e-review.mjs     # full loop: request changes → v2 → approve → precedents → Fast lane → revoke
BASE_URL=http://localhost:3100 node scripts/e2e-hardening.mjs  # bad ids, headers, error codes, concurrent decisions/submits, revoke races, stale pages, affiliates
BASE_URL=http://localhost:3100 node scripts/e2e-team.mjs       # home-page tour, launch dates and deadlines, claims and take-overs, resolved in v2, batch Fast lane approval

# AI on (real model calls), with room in the per-IP limit for a test run
RATE_LIMIT_PER_MIN=40 LLM_GLOBAL_PER_MIN=40 PORT=3101 npm run start:test
BASE_URL=http://localhost:3101 node scripts/e2e-ai.mjs         # AI findings, one call per run, approval gate, injection pair (a few model calls)
BASE_URL=http://localhost:3101 node scripts/e2e-image.mjs      # upload, extraction, image access, bad uploads, image-text comparison, image Fast lane (~10 calls)

# Failure path: a server whose every model call times out
LLM_TIMEOUT_MS=1 PORT=3102 npm run start:test
EXPECT_UNAVAILABLE=1 BASE_URL=http://localhost:3102 node scripts/e2e-ai.mjs

npx tsx scripts/verify-audit-trigger.mts                       # append-only, chain links, an owner's edit is detected (rolled back)
npx tsx scripts/verify-audit-chain.mts                         # follows the whole chain and reports any broken link
npx tsx scripts/verify-app-role.mts                            # the app role can't alter audit history or its triggers
```

The scripts look personas up by name and use unique titles per run, so they can run repeatedly against the same database.

## Eval

```bash
npm run eval                      # rules-only + three AI runs with the cache off; writes evals/results.md (~84 model calls)
npx tsx scripts/eval.mts --mode=rules   # rules only, no model calls; writes evals/results-rules.md
```
