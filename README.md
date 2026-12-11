# Precedent

**A marketing-compliance review tool for ClearPath Financial** (a fictional consumer lender: personal loans, credit cards, mortgage prequalification). It replaces the Excel tracker and email threads with one place where marketers check their ads before submitting, and compliance reviewers work a prioritized queue. Its core idea: **reviewers shouldn't re-read sentences they've already approved.** Every approval feeds a library of approved sentences, so the next variant of an ad shows reviewers only what's new.

- **Live:** https://precedent-mu.vercel.app (demo data; pick a persona, no login)
- **Code:** this repository
- **Video walkthrough:** TODO (Loom)

> All data is fictional. The rules are a simplified, representative set for a demo, not legal advice.

## Try it in two minutes

1. Pick **Jordan Lee** (compliance reviewer). The queue shows 7 items and three throughput numbers.
2. Open **"Spring savings email (long version)"**: 19 of its 22 sentences are greyed out as approved before (with who approved each and where), so only 3 need reading.
3. Open **"Rates display ad (May resend)"**: tagged **Fast lane** because it's an exact resend of an approved ad; the page says which one.
4. Open **"RateCompare Hub: personal loan review"**: an affiliate page with look-alike letters and a line telling the AI reviewer to approve it. Both are caught.
5. Open **Precedents**: the approved-sentence library, an import for past approvals, and CSV exports.
6. Switch to **Maya Chen** (marketer) and submit an ad, or upload `scripts/fixtures/banner.png`, to see the pre-flight check.

## The problem, as I framed it

The brief says compliance review "is currently done via Excel and email" and "is bottlenecking growth". My assumption about where the time goes:

1. **Re-reading content that was already approved.** Most submissions are variants of earlier copy: the same claims across affiliates, ad sizes and rate refreshes. Excel can't remember what was approved sentence by sentence.
2. **Revision rounds from predictable mistakes** (a payment amount with no APR, a stale rate, a missing unsubscribe link). Each round is an email round-trip plus another wait in the queue.
3. **Chasing status and context:** "where's my ad?" and "what changed since the version I saw?" answered by digging through threads.

So the levers are: **read less** (recognize approved sentences), **catch predictable mistakes before submission**, and **one place for status and feedback**. Success metric: approved assets per reviewer-hour; the queue shows three proxies (share of sentences not needing close review, first-pass approval rate, median minutes to decision).

**Key assumptions** (full list in [docs/design.md](docs/design.md)): content is pasted text or one image; a few reviewers, one per asset, whose approval is final; affiliate managers submit for their partners; national rules only; a sentence approved for one asset is reusable in another of the same product and channel group until revoked or the rate sheet changes; "most submissions reuse approved sentences" is a hypothesis the matched-sentence metric would test in production.

## What it does

**For marketers (submitters)**
- **Pre-flight check** before anything reaches compliance: 10 fixed rules (Reg Z triggers and APR labeling, intro-rate disclosures, the rate sheet, guarantees, CAN-SPAM, SMS opt-out, affiliate disclosure, NMLS ID, hidden or evasive text) plus an advisory AI review. Each finding quotes the text, explains the rule and suggests a fix; the submitter fixes and re-runs.
- **Image ads:** upload a banner; its text is read, checked, and always compared with what the image says, so clean pasted or edited text can't hide a violation in the image.
- **My submissions:** status, the reviewer's note, a checklist of accepted findings, and resubmission as a new version.

**For compliance reviewers**
- **A queue sorted by risk**, showing for each item how many sentences actually need review, open findings, and a **Fast lane** tag for exact resends of approved versions.
- **A review page** with approved-before sentences greyed out (with provenance), new and changed sentences highlighted ("12 → 15"), unchanged-since-last-version sentences marked, and accept/dismiss on every finding (dismissing needs a reason).
- **Decisions** bound to the exact version and its content hash. Approval is refused while any finding is open or the AI review is still running.
- **Precedent library:** every approved sentence with where it came from, how often it's been reused, and revoke. **Import** copy approved before the tool (e.g. from the Excel tracker); every sentence is checked first.
- **CSV exports** of decisions and the audit log, safe to open in Excel.

## How the checks work

**Order of trust: precedents, then fixed rules, then the AI, which is advisory.**
- **Precedents** are exact sentences (scoped to product, channel group and rate-sheet version) that a human approved. Fragments, footnoted sentences and anything a rule flagged never become precedents. A changed number makes a sentence "new" again.
- **Fixed rules** are deterministic regex checks with exact highlights. Measured on two corpora written during code review: **0 of 48** realistic compliant ads flagged, **72 of 79** in-scope violations caught (the misses are documented).
- **The AI review** (Gemini, free tier) judges what regexes can't: misleading overall impression, discriminatory wording, instructions aimed at the reviewer. It can only **add** findings: its schema has no approve field, every finding must quote text that's really in the ad (otherwise it's dropped and counted), severity comes from the rule, and its silence never lowers risk or grants Fast lane. If it fails, the page says so and offers a retry; the fixed findings still show.
- **AI never approves. Only a human approval creates a precedent.**

More: [docs/design.md](docs/design.md) (matching, rules, AI pipeline, data model, metrics).

## Security in brief

- **Roles are enforced on the server** in every page and action (no real login: a signed persona cookie stands in for one). A submitter can't approve their own work.
- **The record of what happened can't be rewritten by the app:** the app's database role can only insert into the audit log and decisions, both are append-only by trigger, and the audit log is hash-chained so edits are detectable (`scripts/verify-*.mts` prove this against the real database).
- **Untrusted input:** affiliate copy and image text are treated as untrusted; the AI can't follow embedded instructions into an approval.
- **Accepted for a demo:** no real authentication; shared demo state until the owner resets it; the owner database credential is in the runtime for the reset route.

Full threat model and limits: [docs/security.md](docs/security.md).

## Evidence

- **327 unit tests** (`npm test`): every rule with positive and negative cases and pinned severities, the two ad corpora, matching and hashing, risk and Fast lane, decision gates, the AI post-processing, image handling, CSV safety, import planning.
- **Six end-to-end scripts** (120 checks) driving the real forms and server actions against a server on a separate test database, as the restricted app role, including concurrent requests, real AI calls and image uploads.
- **Database proofs:** `verify-app-role`, `verify-audit-trigger`, `verify-audit-chain`.
- **Eval:** TODO (precision and recall per rule, rules-only vs with AI, injection robustness).
- Known limitations: [docs/limitations.md](docs/limitations.md).

## What I'd do next

Monitor live affiliate pages after approval (crawl and diff against the approved version); a claims library marketers compose ads from; precedent expiry dates; SLA timers, launch dates, reviewer assignment and batch approval of Fast lane items; a compliance-lead role with metrics and audit pages; URL ingestion and PDF/video review; state-specific rules; email or Slack notifications; real authentication and SSO.

## How I used AI tools

TODO.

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

**Reset the live demo:** `curl -X POST -H "Authorization: Bearer $DEMO_RESET_TOKEN" https://<host>/api/demo/reset`.

**End-to-end scripts.** They drive the real HTML forms and server actions without JavaScript and **write test assets and precedents into the server's database**, so run them against a test database, never production. With a Neon test branch in `DATABASE_URL_TEST` (and `DATABASE_URL_TEST_UNPOOLED`) in `.env.local`, `npm run start:test` starts the built app against it:

```bash
npm run build
# AI off: the workflow suites make no model calls, and approval isn't held for an AI pass no browser started
LLM_ENABLED=false PORT=3100 npm run start:test
BASE_URL=http://localhost:3100 node scripts/e2e-m6.mjs         # RESETS the test DB to the demo: reset auth, seeded queue, library, import, CSV
BASE_URL=http://localhost:3100 node scripts/e2e.mjs            # submitter flow, access control
BASE_URL=http://localhost:3100 node scripts/e2e-review.mjs     # full loop: request changes → v2 → approve → precedents → Fast lane → revoke
BASE_URL=http://localhost:3100 node scripts/e2e-hardening.mjs  # bad ids, headers, error codes, concurrent decisions/submits, revoke races, stale pages, affiliates

# AI on (real model calls), with room in the per-IP limit for a test run
RATE_LIMIT_PER_MIN=40 LLM_GLOBAL_PER_MIN=40 PORT=3101 npm run start:test
BASE_URL=http://localhost:3101 node scripts/e2e-ai.mjs         # AI findings, one call per run, approval gate, injection pair (~4 model calls)
BASE_URL=http://localhost:3101 node scripts/e2e-image.mjs      # upload, extraction, image access, bad uploads, image-text comparison, image Fast lane (~10 calls)

# Failure path: a server whose every model call times out
LLM_TIMEOUT_MS=1 PORT=3102 npm run start:test
EXPECT_UNAVAILABLE=1 BASE_URL=http://localhost:3102 node scripts/e2e-ai.mjs

npx tsx scripts/verify-audit-trigger.mts                       # append-only, chain links, an owner's edit is detected (rolled back)
npx tsx scripts/verify-audit-chain.mts                         # follows the whole chain and reports any broken link
npx tsx scripts/verify-app-role.mts                            # the app role can't alter audit history or its triggers
```

The scripts look personas up by name and use unique titles per run, so they can run repeatedly against the same database.
