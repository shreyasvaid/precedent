# Precedent

Marketing compliance review for ClearPath Financial, a fictional consumer lender (take-home project). Marketers run a pre-flight check before compliance sees an ad. Reviewers work from one queue instead of a spreadsheet and email threads. When a reviewer approves an asset, they can keep its sentences as precedents. A later submission that reuses an approved sentence shows it greyed out, so the reviewer reads closely only what is new.

- **Live URL:** TODO (Vercel URL)
- **Demo video:** TODO (Loom, about 2.5 min)
- **2-minute demo path:** TODO. This needs the M6 seed. Today `npm run seed` creates only the five personas, so a fresh database starts with an empty queue. Planned path: "Pick Jordan Lee (Reviewer) and open the item showing 3 of 22 sentences need review."

> All data is fictional. The rules are a simplified, representative set for a demo, not legal advice.

### Build status

| Area | Status |
|---|---|
| Personas, submit, pre-flight (fixed rules + precedent matching), My submissions | Built (M2) |
| Queue, review, accept/dismiss, approve/request changes, resubmit, precedents, revoke, 3 metrics | Built (M3) |
| Fixes from two rounds of code review: race conditions, rule accuracy, precedent safety, hardening | Built (M3.5, M3.6) |
| LLM pass (Gemini, advisory, add-only) | Not built (M4) |
| Image upload and text extraction | Not built (M5) |
| Demo seed, reset route, audit hash chain, non-owner DB role, `/precedents` page, CSV export | Not built (M6) |
| Evals | Not built (M7) |
| Extra rules, URL ingestion, SLA/filters, metrics and audit pages, fallback LLM | Not built (M8–M12) |

---

## Problem framing

**What Excel + email does today (assumed).** The spreadsheet tracks one row per asset: submitter, product, channel, reviewer, status, round, comments and approval date. The creative travels as an email attachment or pasted copy. Feedback comes back as a reply, and someone updates the row by hand.

**Where the time goes (hypothesis).**
1. **Re-reading content that was already approved.** Many submissions are variants of earlier copy: the same claim across affiliates, ad sizes or a rate refresh. Excel does not remember what was approved sentence by sentence.
2. **Revision rounds caused by predictable mistakes**, such as a payment amount with no APR, a stale rate or a missing unsubscribe link. Each round is an email round-trip plus another wait in the queue.
3. **Chasing status and context.** People answer "where's my ad?" and "what changed since the version I saw?" by digging through email threads.

**The idea.** Faster review only helps until volume grows. The bigger levers are:
- reducing what a human has to read closely
- catching predictable mistakes before an asset is submitted
- replacing the email loop with one place to see status and feedback

**Who submits.** In-house marketers send high volume and repeat the same mistakes. Affiliate managers submit partner content, which is the highest risk because ClearPath is still responsible for what affiliates publish.

**Success metric.** Approved assets per reviewer-hour. The queue header shows three proxies for it: the share of sentences that need no close review, the first-pass approval rate, and the median minutes from opening an item to deciding it (definitions under [Metrics](#metrics)).

### Assumptions

- Content is pasted text. Single-image upload (PNG/JPG) is planned but not built. PDFs, multi-page creatives and video are out of scope.
- The claim that many submissions reuse approved sentences is a **hypothesis**. The matched-sentence metric is how production use would test it.
- The team has a few reviewers handling dozens of assets a week, and each asset gets one reviewer.
- Affiliate content is reviewed before it goes live. Monitoring live affiliate pages afterward is out of scope.
- Rules are national only, with no state-specific variations.
- Three products (personal loan, credit card, mortgage prequalification) and seven channels (`email`, `sms`, `social`, `display`, `search`, `landing_page`, `affiliate_page`). The rate sheet is fictional (`src/config/products.ts`, version `2026-12-01`).
- An asset counts as affiliate content if the submitter is an affiliate manager **or** the channel is `affiliate_page` (`src/lib/assets.ts` `recomputeAsset`).
- There are two roles, submitter and reviewer. There is no compliance-lead role yet, and one analyst's approval is final (no second-level, legal or brand sign-off).
- Affiliates never log in. Affiliate managers submit partner content on their behalf.
- A sentence approved in one asset is acceptable in another asset of the same product and channel group. Landing pages and affiliate pages share the "web" group.
- Approvals don't expire. The only automatic reset is a rate-sheet change, which invalidates every precedent for that product.
- The precedent library starts empty. Migrating previously approved copy from the old tracker is planned (M6 import), so the throughput gain grows with use.
- Submitters may submit with open blockers; the reviewer sees them. There is no reject or withdraw state, and no launch dates, SLAs or reviewer assignment yet (planned M10).
- Rules are owned by engineering and change through code review; there is no in-app rule editor.
- Feedback reaches submitters through an in-app badge, not email.
- Record-retention periods and exam export formats are not modeled.

### Product principles

- **AI never approves, and AI silence never counts as safety.** Risk level and Fast lane use deterministic signals only. (Today there is no AI in the loop at all. See [AI design](#ai-design).)
- **Only an explicit human decision creates a precedent.** Reviewers can untick any sentence they don't want reused and can revoke a precedent later.
- **Matched sentences are greyed out, never hidden.** Rules still run on the whole text, including matched sentences.
- The UI never says "no issues found". Every findings panel lists the rules checked and what was not checked: images, layout, how conspicuous disclosures are, and overall impression.

---

## What I built

TODO: 2–3 screenshots (queue with the "N of M" column, review page with greyed sentences and the precedent checklist, submitter pre-flight).

**Submitter (marketer or affiliate manager)**
1. **Submit:** title, product, channel and pasted copy. An affiliate manager must pick one of their own partners. The server takes the submitter type from the user record, never from the form.
2. **Pre-flight:** fixed rules and precedent matching run on the server. Each sentence is shaded as matched, numbers changed or new. Each finding shows the rule, an explanation and a suggested fix. The submitter edits and re-runs as often as needed, then submits.
3. **My submissions:** status, open findings, and a "New feedback" badge when a reviewer decides. After a reviewer requests changes, the accepted findings stay visible as a checklist while the submitter edits the next version.

**Reviewer (compliance analyst)**
4. **Queue:** sorted by risk, then by time waiting. Each row shows "N of M sentences" needing review, open findings and blockers, a Fast lane tag, product, channel and submitter. The header shows three metrics over the last 30 days.
5. **Review:**
   - Matched sentences are greyed out and show when they were approved, by whom and in which asset, with a **Revoke** link that requires a reason.
   - Sentences whose numbers changed show the change, e.g. "12 → 21".
   - Sentences unchanged from the previous submitted version are marked.
   - Findings can be accepted or dismissed. Dismissing requires a reason from a fixed list.
6. **Decide:**
   - **Approve** requires that no findings are open or accepted. Every finding has to be dismissed with a reason.
   - **Request changes** requires either a note or at least one accepted finding.
   - On approval, a checklist of new and numbers-changed sentences decides which become precedents. Ineligible sentences are shown unticked and locked, with the reason.
7. **Resubmit:** after changes are requested, the submitter's first edit creates v2. It is checked the same way, and the reviewer sees what is unchanged since v1.
8. **Audit:** every state change writes a row to `audit_events`. A database trigger rejects `UPDATE` and `DELETE` on that table.

### Fixed rules (10)

`src/rules/`. Each rule runs on the original text with exact offsets and has positive and negative unit tests (`src/rules/__tests__/`).

| ID | Applies to | Severity | Checks |
|---|---|---|---|
| `HIDDEN_TEXT` | all | blocker | Invisible characters (except inside emoji), text-direction overrides, styled look-alike letters (full-width, bold/italic math letters, circled letters), words mixing Latin with Cyrillic, Greek, Armenian or Cherokee letters, and instruction-like text aimed at an AI reviewer |
| `REGZ_CLOSED_TRIGGER` | personal loan, mortgage | blocker | A trigger term (payment amount, number of payments or period, down payment, finance charge) requires the APR and repayment terms |
| `REGZ_RATE_AS_APR` | all | major | A rate or interest percentage not labeled as an APR |
| `REGZ_INTRO_RATE` | credit card | blocker | A promotional APR needs an intro label, a duration and the APR that applies afterward |
| `RATE_SHEET_MISMATCH` | personal loan, credit card | blocker | Any stated APR must be on the current rate sheet |
| `PROHIBITED_GUARANTEE` | all | blocker | "Guaranteed approval" and variants ("guaranteed loan approval", "100% approval"), "everyone/everybody/all applicants approved", "no/zero/without a credit check", "risk-free", "free money". Tolerates punctuation and HTML line breaks between words; skips a negation right before the phrase |
| `CANSPAM_EMAIL` | email | blocker | Unsubscribe mechanism and a postal address |
| `SMS_OPT_OUT` | sms | blocker | Brand name and opt-out instructions |
| `AFFILIATE_DISCLOSURE` | affiliate submitter or affiliate page | blocker | Discloses the paid relationship |
| `MORTGAGE_NMLS` | mortgage | blocker | Company name and the correct NMLS ID |

The citations shown in the app are short labels for simplified rules, not legal analysis.

### Risk and Fast lane (deterministic, `src/lib/risk.ts`, `src/lib/assessment.ts`)

- **High:** any blocker that is open or accepted, or an affiliate mortgage asset.
- **Medium:** any major finding that is open or accepted, or an affiliate asset with any sentence that is not matched.
- **Low:** everything else.
- **Fast lane:** low risk, not affiliate, no findings open or accepted, no `HIDDEN_TEXT` finding at all (even a dismissed one), every sentence matched, **and the version's sentences, in order, are identical to a version that was approved before**. Every sentence matching on its own is not enough: dropping or reordering approved sentences, such as leaving out a disclosure, changes what the ad says. Fast lane is a tag; a human still approves.
- These values are computed live wherever they're shown (`assessVersions`), so a revoked precedent or a new approval is reflected immediately. `recomputeAsset` also stores a snapshot on the asset after every change.

---

## AI design

**Status: planned (M4), not built.** Today every check is deterministic. The `check_runs` table records `llm_status = 'skipped'` for every run.

The plan:
- **Order of trust:** precedents first, fixed rules second, the LLM last and advisory only.
- **Add-only:**
  - The LLM can add findings. It cannot remove or downgrade fixed findings.
  - Its output never makes an asset Fast-lane eligible and never lowers risk.
  - Its response has no approve or verdict field.
- **Quote anchoring:** every AI finding must quote text that appears within one sentence of the asset. Findings that can't be anchored are dropped and counted (`check_runs.unanchored_dropped`).
- **The LLM sees the whole asset**, with new sentences marked, because an approved sentence placed next to new copy can still mislead.
- **Failure is visible:** zod validation, one retry, a timeout, then a banner while fixed findings still show. `LLM_ENABLED=false` is a kill switch.
- **Data handling:** the free Gemini tier may use prompts to improve the product, so the demo uses only synthetic content. Production would use a paid tier or Vertex AI with no-training terms.

---

## Security

Real authentication is out of scope. This section says what the build enforces and where that stops.

**Identity and roles**
- The demo has a persona picker with no login. Anyone with the URL can act as any persona, including a reviewer.
- The persona cookie (`precedent_persona`) holds `<userId>.<HMAC-SHA256>` signed with `SESSION_SECRET` (`src/lib/session-token.ts`). Parsing is strict, and the signature is compared in constant time. The cookie is `httpOnly` and `SameSite=Lax`, is `Secure` in production, and expires after 7 days. There is no server-side session store or revocation. Rotating `SESSION_SECRET` logs everyone out.
- The role is looked up in the database on every page and server action. It is never read from the cookie. Server actions re-check the caller because they can be reached by a direct POST.
- `src/proxy.ts` sends any request without a valid signed cookie to the picker with a real 307. It checks only the signature. Authorization happens in each page and action.
- Submitters can see and edit only their own assets. Reviewers can open any asset but see only submitted versions.

**Separation of duties**
- A reviewer cannot approve or request changes on an asset they submitted. This is checked on the server inside the decision transaction (`approvalBlockers` and `requestChangesBlockers` in `src/lib/review.ts`) and unit-tested.
- In this build the role split already prevents it, because reviewers cannot submit. The check is a second layer.
- This holds only **given an identity**. The persona picker is not identity: one person can switch personas and both submit and approve.

**What an approval binds to**
- A decision records the version id and the version's `content_hash`: SHA-256 over the text, plus the image bytes once images exist.
- A submitted version is frozen. Edits after "request changes" create a new version, which never inherits an earlier approval.
- An approval is refused if a newer version arrived while the reviewer was looking (`stale-version`), or if the set of sentences shown as approved-before changed since the page loaded, for example because a precedent was revoked (`matches-changed`).
- The decisions table allows one decision per version (a unique index).
- An approval does not record the rule-engine version or rate-sheet version it was made under. An approved asset is not re-reviewed automatically when the rate sheet changes. Its precedents do stop matching new submissions, because the rate-sheet version is part of the precedent hash.

**Integrity under concurrency**
- Every state change locks the asset row (`SELECT … FOR UPDATE`) and re-checks state inside the transaction. Revoking a precedent locks the affected assets first, in id order, before touching the precedent, so it can't deadlock with a submitter's re-check.
- Revoking never rewrites sentence rows. A sentence matched to a revoked precedent is read as "new" everywhere (`effectiveMatch`), which also covers a check that was in flight during the revoke, and keeps old versions' history intact.
- Double submits and two reviewers deciding at once cannot both succeed.
- Precedent inserts use `ON CONFLICT DO NOTHING`, so two approvals sharing a sentence both succeed with one precedent.
- `scripts/e2e-hardening.mjs` tests these cases against a running server.

**Audit log**
- `audit_events` is append-only through a `BEFORE UPDATE OR DELETE` trigger (`drizzle/0001_audit_append_only.sql`). `scripts/verify-audit-trigger.mts` shows that both are rejected.
- **Limit:** the app currently connects as the **database owner role**. That role can drop the trigger, and `TRUNCATE` is not blocked by a row trigger. The trigger stops accidental changes by the application, not a malicious owner.
- Planned for M6: a hash chain (`prev_hash` and `hash` columns exist but are always null today) and an app role with only INSERT/SELECT on `audit_events`. Even then the log is tamper-evident against the application, not against the database owner. Production would anchor the head hash outside the database.

**Input handling and headers**
- Pasted content is capped at `MAX_CONTENT_CHARS` (default 8000), titles at 120 characters, notes at 2000 and reasons at 300.
- Ids from URLs and forms are parsed strictly. A bad id gives "not found", never a 500 (`src/lib/ids.ts`).
- Errors travel in the URL as fixed codes mapped to fixed messages, so a crafted link cannot make the app display arbitrary text.
- Control characters (such as NUL) are rejected in titles and copy and stripped from notes and reasons.
- Content is rendered as text. No user HTML is rendered.
- Headers (`next.config.ts`):
  - `X-Frame-Options: DENY` and a CSP with `frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'`. There is no `script-src` policy.
  - `X-Content-Type-Options: nosniff` and `Referrer-Policy: strict-origin-when-cross-origin`.
  - `X-Powered-By` is removed.

**Prompt injection and rule evasion**
- Affiliate copy is treated as untrusted. `HIDDEN_TEXT` flags look-alike characters, invisible characters and instruction-like text as a compliance finding.
- Phrase rules tolerate punctuation splits.
- Affiliates never get Fast lane.
- Sentence fragments, sentences with a footnote marker or any finding, sentences in special Unicode forms, and every sentence in an asset with a `HIDDEN_TEXT` finding can never become precedents.
- The structural controls for the LLM (add-only, silence never routes anything) arrive with M4.

**Accepted risks in this build**
- No real authentication.
- **Shared demo state:** every visitor uses one database. Visitors can create assets, approve them, create precedents and revoke them, and those changes are visible to everyone. The reset route (`DEMO_RESET_TOKEN`) is not built yet. The e2e scripts also write test assets and precedents into whatever database the server points at.
- No rate limiting yet. The tables exist, and limits are planned with the LLM endpoint in M4. Until then anyone can create assets in the shared database. There is no URL fetching, so there is no SSRF surface.
- A cross-origin server-action POST is blocked by Next's Origin check, but answered with a 500 rather than a 403.

---

## Eval results

TODO (M7). Planned: about 16 cases in `evals/dataset.json` (clean, violating, 2 injection pairs, 1 evasion case). Report precision and recall per rule, false positives on clean cases, rules-only vs full mode, and injection robustness. Report honestly.

What exists today:
- **288 unit tests** (`npm test`): every fixed rule (positive and negative cases, pinned severities), segmentation and hashing (including "12 months vs 21 months does not match"), precedent eligibility, risk and Fast lane, review gates and separation of duties, cookie signing and id parsing.
- **Two regression corpora** written during code review (`src/rules/__tests__/fixtures/`), run as tests:
  - 48 realistic **compliant** ads across every product and channel: **0 produce a finding** (an earlier version of the rules flagged 31% of them).
  - 79 in-scope **violating** ads, including evasion attempts: **72 are fully caught (91%)**, up from 44%. The 7 known misses are listed in `corpus.test.ts` and under [Known limitations](#known-limitations); 5 of them are evasion tricks that are still caught as `HIDDEN_TEXT` blockers.
- **Three end-to-end scripts** that drive the real forms against a running server, sending the same Origin header a browser does (63 checks; see [Run locally](#run-locally)).

---

## Architecture and data model

- **Stack:** Next.js 16 (App Router, server actions, `cacheComponents`) and TypeScript on Vercel; Tailwind CSS v4; Postgres on Neon through Drizzle ORM with `drizzle-orm/neon-serverless` (a WebSocket Pool, because approving an asset needs a real interactive transaction); zod; vitest.
- **No API layer:** pages are server components and every write is a server action in `src/app/actions.ts`. There are no queues, workers or third-party auth.
- **Pure logic is kept apart from the database so it can be unit-tested:**
  - `src/rules/` (the fixed rules)
  - `src/lib/claims.ts` (segmenting, hashing, matching, eligibility)
  - `src/lib/risk.ts`
  - `src/lib/review.ts` (decision gates)
  - `src/lib/preflight.ts`

  Database access lives in `src/lib/assets.ts` and `src/lib/queue.ts`.

### Precedent matching (`src/lib/claims.ts`)

- **Segment:** split on whitespace after `.`, `!` or `?`, or on line breaks. All offsets refer to the original text.
- **Normalize for hashing only:** NFKC, strip zero-width characters, lowercase, collapse whitespace. The template form replaces each number with `{n}`. A sentence that uses special Unicode forms (superscripts, styled letters: anything NFKC changes) never matches, because it reads differently from the plain version it would hash to.
- **Hash:** `sha256(JSON.stringify([product, channelGroup, RATE_SHEET_VERSION, text]))`, giving an exact hash and a template hash.
  - Channel groups: email; sms; ads (social, display, search); web (landing and affiliate pages).
  - Because the rate-sheet version is in the key, a new rate sheet invalidates every precedent for that product.
- **Match** against live precedents for the same product, channel group and rate sheet:
  - exact hit → **matched**
  - template-only hit → **numbers changed**, which counts as new for review, risk and Fast lane
  - otherwise → **new**
- **Never eligible to become a precedent:**
  - fragments: a piece that doesn't end in `.`, `!` or `?`, is followed by a piece starting in lowercase (a sentence broken across lines), or ends at an abbreviation like "U.S." or "Inc."
  - sentences that depend on context elsewhere: footnote markers (`*`, `†`, `§`, superscripts, `(1)`, `[1]`), "see terms/details/disclosures/below", "terms apply"
  - sentences in special Unicode forms
  - sentences overlapping any finding, whether open, accepted or dismissed
  - every sentence in an asset with a `HIDDEN_TEXT` finding

  The server re-checks eligibility. The checkboxes on the page are only a convenience. These rules trade recall for safety: a reused fragment could drop the qualifier that made the original acceptable.
- **Revoke:** the precedent stops matching at once, everywhere. Sentence rows aren't rewritten; a match to a revoked precedent is read as "new". Assets that were already approved keep their approval.

### Tables

| Table | Purpose |
|---|---|
| `users` | Personas: role, submitter type, job title, affiliate partners |
| `assets` | One per creative: product, channel, affiliate partner, status, risk level, Fast lane, update badge, `submitted_at` |
| `versions` | Immutable once submitted: text, `content_hash`, `sequence_hash` (its sentences in order), optional image, text source, `submitted_at` |
| `claims` | Sentences of a version, with spans, hashes, match type and the precedent matched |
| `findings` | Rule findings with span, explanation, fix and reviewer status / dismiss reason |
| `check_runs` | One per check run (LLM status, model, engine version, latency) |
| `review_opens` | First time each reviewer opened each version (for time to decision) |
| `decisions` | Approve / request changes, bound to a version and its `content_hash` |
| `precedents` | Approved sentences with provenance (decision, source asset, approver) and revocation |
| `audit_events` | Append-only event log |
| `llm_cache`, `rate_limits` | Created for M4, unused today |

**Status machine:** `draft → in_review → changes_requested → in_review → … → approved`. Approved is final. Changing an approved ad means submitting a new asset.

**Changes from the original data model in the plan**
- `assets.submitted_at`: when the asset last entered the queue. Drives queue age.
- `versions.submitted_at`: null while the submitter is editing. Once set, the version is frozen, and the next edit creates a new version.
- `users.title` and `users.affiliate_partners`: shown in the persona picker. The partner list limits which partners an affiliate manager can submit for.
- `precedents.source_asset_id`: provenance link ("approved in asset #212").
- Unique index on `decisions.version_id`: one decision per submitted version. Unique index on `review_opens(version_id, reviewer_id)`: only the first open is kept. Migration `0003` deleted earlier duplicate opens before adding it.
- `versions.sequence_hash`: fingerprint of a version's sentences in order. Fast lane requires it to equal an approved version's.
- `check_runs.prompt_version` currently stores the fixed-rule engine version (`fixed-rules-1`).

### Metrics

`src/lib/queue.ts` `queueMetrics`, over the last 30 days:
- **Sentences not needing close review:** matched sentences as a share of all sentences in versions submitted in the window. Each resubmitted version is counted again, and numbers-changed sentences count as needing review.
- **First-pass approval rate:** among assets whose *first* decision falls in the window, the share where that first decision was an approval.
- **Median time to decision:** median minutes from the deciding reviewer's first opening of that version to the decision.
  - An "open" is recorded when the review page is rendered while the asset is in review, even if the reviewer only glanced at it.
  - Opens by other reviewers are ignored.
- Until the M6 seed exists, these numbers come only from whatever is in the database. TODO: label seeded numbers "demo data" in the UI.

### Known limitations

**Precedent matching**
- Sentence splitting breaks after abbreviations ("Inc. Apply", "U.S. residents"). It breaks the same way every time, so hashing stays consistent; such fragments are never stored as precedents.
- Matching is per sentence. Fast lane requires a whole approved version, but a reviewer still sees individually matched sentences greyed out inside new copy, and judges the overall impression.
- Any change in wording, including punctuation, makes a sentence new. That only ever causes a miss, never a false match.
- Precedents don't carry across channel groups or products, and a rate-sheet change resets all of them.
- When several precedents share a template, the first one loaded is shown as the reference.

**Rules** (regex heuristics: English, text only, national)
- `REGZ_CLOSED_TRIGGER` looks for a stated APR and repayment terms anywhere in the asset, not next to the trigger, and reports only the first trigger. It doesn't check that the APR matches the payment example.
- `REGZ_INTRO_RATE` treats any APR below the card's purchase-APR minimum (or "0% interest") as promotional, and needs the intro label and duration in the promo's own sentence.
- `RATE_SHEET_MISMATCH` checks APR values only, not loan amounts, terms or fees. The card rate sheet has no penalty or cash-advance APR, so a real one would be flagged.
- Presence checks (unsubscribe, postal address, "ClearPath" in SMS, affiliate disclosure, company name and NMLS) can't judge placement, prominence, whether a link works, or whether an address is real.
- Known misses from the violating corpus: a guarantee written entirely in styled letters, look-alike letters or with invisible characters inside the word is caught as `HIDDEN_TEXT` but not also named as a guarantee; a rate written in superscript digits isn't read as a number; "Interest rate 9.99% (APR shown at checkout)" isn't flagged because "APR" is in the same sentence.
- Out of scope for fixed rules (the M4 AI pass or a human): leetspeak and letter-spaced words, promos with no rate number ("No interest until 2028"), sarcastic or negated disclosures, brand impersonation through a URL, prominence and layout.
- Not yet implemented from the original plan: open-end credit triggers, prequalification and soft-pull claims, FCRA prescreen ("pre-approved"), Equal Housing Opportunity, unsubstantiated superlatives ("lowest rates") (M8).

**Workflow**
- No reject decision, comments, SLA timers, assignment or notifications yet. The "New feedback" badge clears when the submitter opens the asset.
- Opening the review page records a review-open row, and opening an asset clears its badge: both are writes during a page render.
- **HTTP status codes while streaming:** pages render inside Suspense boundaries, so a not-found page or an in-page redirect (for example, the wrong role for a page) arrives with HTTP 200 and the 404 page or a client-side redirect. Requests with no valid cookie get a real 307 from `src/proxy.ts`.
- **Log noise:** the first database connection opened inside a server action makes Next log a "blocking-prerender-crypto" error, because the Neon driver generates random bytes for its WebSocket handshake. The request succeeds; nothing reaches the user.

---

## What I'd do next

- A claims library marketers compose from
- Precedent expiry dates
- Affiliate drift monitoring (crawl and diff against the approved version, with an SSRF guard)
- URL ingestion, image and PDF review, conspicuousness checks
- SLA timers, notifications, SSO
- State-specific rules

TODO: revisit once M4–M12 are done, and move anything built out of this list.

---

## How I used AI tools while building

TODO.

---

## Run locally

Requires Node 22+ (the Neon driver uses the global `WebSocket`) and a Postgres database (Neon recommended).

Create `.env.local`:

| Variable | Used today? | Purpose |
|---|---|---|
| `DATABASE_URL` | yes | Neon pooled connection string (app and scripts) |
| `DATABASE_URL_UNPOOLED` | optional | Direct connection for migrations. Falls back to `DATABASE_URL` |
| `SESSION_SECRET` | yes, required | Signs the persona cookie (`openssl rand -hex 32`) |
| `MAX_CONTENT_CHARS` | yes | Pasted content cap (default 8000) |
| `DEMO_RESET_TOKEN` | not yet (M6) | Owner-only demo reset route |
| `LLM_ENABLED`, `GEMINI_API_KEY`, `GEMINI_MODEL`, `LLM_TIMEOUT_MS`, `LLM_MIN_CONFIDENCE` | not yet (M4) | AI pass |
| `RATE_LIMIT_PER_MIN`, `LLM_GLOBAL_PER_MIN`, `LLM_DAILY_BUDGET` | not yet (M4) | Abuse limits |
| `MAX_IMAGE_BYTES` | not yet (M5) | Image upload cap |

```bash
npm install
npm run db:migrate   # drizzle-kit migrate (includes the audit trigger)
npm run seed         # creates the five demo personas (idempotent); full demo seed is M6
npm run dev
```

**npm scripts:** `dev`, `build`, `start`, `lint`, `typecheck` (`next typegen && tsc --noEmit`), `test` (vitest), `db:generate`, `db:migrate`, `seed`.

**End-to-end scripts.** Run them against a running server (`npm run build && npm start`). They drive the real HTML forms without JavaScript and **write test assets and precedents into the server's database**:

```bash
BASE_URL=http://localhost:3000 node scripts/e2e.mjs            # submitter flow, access control
BASE_URL=http://localhost:3000 node scripts/e2e-review.mjs     # full loop: request changes → v2 → approve → precedents → Fast lane → revoke
BASE_URL=http://localhost:3000 node scripts/e2e-hardening.mjs  # bad ids, headers, error codes, concurrent decisions/submits, revoke races, stale pages, affiliates
npx tsx scripts/verify-audit-trigger.mts                       # UPDATE/DELETE on audit_events are rejected (rolled back)
```

The scripts look personas up by name and use unique titles per run, so they can run repeatedly against the same database.
