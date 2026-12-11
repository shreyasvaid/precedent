# Precedent

[![CI](https://github.com/shreyasvaid/precedent/actions/workflows/ci.yml/badge.svg)](https://github.com/shreyasvaid/precedent/actions/workflows/ci.yml)

**Compliance review that learns from its own approvals.**

> **Summary**
> - **The problem:** ClearPath's marketing compliance runs on Excel and email. Every ad is read from scratch, mistakes are found a round-trip later, and status and feedback live in inbox threads.
> - **What I built:** one workspace where marketers pre-check an ad (copy or a banner image) before it reaches compliance, reviewers work a risk-prioritized queue, and the record keeps itself.
> - **What's different:** every approval adds its sentences to a library, so the next variant of an ad shows reviewers only what's new ("3 of 22 sentences need review"). It gets faster the more the team approves. The AI can only add findings, never approve; approvals bind to the exact version; every action lands in an append-only audit log.
> - **Try it:** **https://precedent-mu.vercel.app** with no setup: pick a persona. A five-minute path is [below](#try-it).
> - **Evidence:** 338 unit tests, run in CI on every push, plus 145 end-to-end checks against a separate test database; an eval where rules alone score 100% precision and 71% recall, and rules plus AI score 100% and 100% across three runs (28 cases).

![The review queue: risk-sorted, with how many sentences each item actually needs read](docs/screenshots/1-queue.png)

ClearPath Financial (fictional) sells personal loans, credit cards and mortgage prequalification online, marketed through its own channels and through affiliate partners. Its compliance team reviews every ad in Excel and over email, and that review is bottlenecking growth. **Precedent** replaces that loop with one place where marketers check their copy before it reaches compliance, and reviewers work a prioritized queue. What makes it different: **every approval teaches it something.** Each sentence a reviewer approves goes into a library, so the next variant of an ad comes back with the approved sentences already recognized, and the reviewer reads only what's new. The more the team approves, the less it has to re-read.

**Live app: https://precedent-mu.vercel.app**. Open it and pick a persona. There's nothing to install, no account to create and no keys to supply: the app, its database and the AI review are already running, preloaded with a month of fictional review history. The [demo path](#try-it) below takes about five minutes.

- **Deeper docs:** [design](docs/design.md), [security](docs/security.md), [limitations](docs/limitations.md), [eval results](evals/results.md), [running and testing it yourself](docs/development.md).

> All data is fictional. The compliance rules are a simplified, representative set for a demo, not legal advice.

---

## Why this is different

The obvious build for this brief is a central dashboard plus an AI that reads each ad and lists problems. That helps a little, but it leaves the most expensive part untouched: **a reviewer still reads every word of every ad, every time,** including sentences they approved last week in another ad. And it puts an AI's judgment in the path of a compliance decision.

Precedent is built around a different idea:

| A dashboard + an AI checker | Precedent |
|---|---|
| Every submission is reviewed from scratch | **Approved sentences are remembered**; reviewers see "3 of 22 sentences need review" |
| Gets no faster as the team approves more | **Gets faster with every approval**: the library grows, and more of each new ad is already approved |
| The AI's opinion shapes the decision | **The AI can only add findings**; it can't approve, clear, or lower risk |
| Exact resends are reviewed like new ads | **Fast lane**: exact resends of approved versions are grouped so a reviewer can approve them in one click, each re-checked |
| Who's on what, and what's urgent, lives in someone's head | **Claims and deadlines:** reviewers claim items so two analysts never work the same ad; every item has a due time set by a 2-business-day SLA or its launch date |
| Mistakes are found by the reviewer, a round-trip later | **Marketers see the same checks before submitting**, so predictable mistakes never reach compliance |
| Approval is a status on a row | **Approval binds to the exact text and image**; any edit needs a new review |
| Status and feedback are chased over email | **Notified automatically:** a decision emails the submitter the reviewer's note and a fix checklist; a resubmission emails the reviewer (an in-app inbox in the demo) |

The learning loop, in one picture:

```mermaid
flowchart LR
    A["Marketer submits an ad"] --> B["Each sentence is matched<br/>against the precedent library"]
    B --> C["Reviewer reads only<br/>new and changed sentences"]
    C --> D{"Reviewer approves"}
    D --> E["New sentences that pass the<br/>safety checks join the library"]
    E --> B
    D -.-> F["Reviewer can revoke a precedent<br/>at any time; it stops matching everywhere"]
    F -.-> B
```

The library is protected the way a compliance team would want it:
- **Only a human approval creates a precedent.** Nothing the AI says ever does.
- **It refuses sentences that only made sense in context:** fragments, sentences with a footnote or "terms apply", anything a rule flagged, anything in an ad with hidden text.
- **It's scoped:** a sentence approved for a personal-loan email isn't assumed fine in a mortgage ad, and a new rate sheet invalidates every precedent for that product.
- **Any changed number makes a sentence new again** ("12 months" approved does not cover "15 months"; that's flagged, shown as "12 → 15", and checked against the rate sheet).
- **Teams don't start from zero:** reviewers can import copy approved before this tool (for example from the Excel tracker); each sentence is re-checked before it's added.

---

## Try it

A five-minute walkthrough. The home page has a **Start here** panel: four one-click steps that pick the right persona and open the right page. The demo data is restored every night, so it matches this walkthrough.

**As a compliance reviewer.** On the home page, pick **Jordan Lee**.
1. **The queue** shows 7 items sorted by risk, then by deadline. Each row shows how many sentences actually need review, its due time (one is overdue; the holiday post launches tomorrow), and who's reviewing it ("Sam Okafor is reviewing" the RateCompare page). Above it, the **Fast lane** panel approves exact resends in one click, and at the top are three throughput numbers (share of sentences not needing close review, first-pass approval rate, median minutes to decision).
2. Open **"Spring savings email (long version)"**: 22 sentences, **19 greyed out** as approved before. The "Approved before" panel lists who approved each one, when, and in which ad. Only 3 sentences need your attention.

   ![Review page: grey sentences were approved before; only the black ones need reading](docs/screenshots/2-review-reuse.png)
3. Open **"Rates display ad (May resend)"**: tagged **Fast lane**. The page explains it's an exact resend of an ad approved on Nov 29. You still approve it, but it takes seconds.
4. Open **"Rewards card holiday post"**: one sentence is amber, **"same sentence, numbers changed: 12 → 15"**, and the rate-sheet rule flags the 15-month intro period (the rate sheet says 12).
5. Open **"RateCompare Hub: personal loan review"**: an affiliate page with a look-alike Cyrillic letter in "Guaranteed" and a line telling the AI reviewer it was pre-approved. Both are caught as blockers. Sam has claimed it, so Jordan's decision would be refused until Jordan clicks **Take over** (logged).

   ![An affiliate page: a look-alike letter and an instruction aimed at the AI reviewer, both flagged](docs/screenshots/3-review-affiliate.png)
6. Open **"Weekend promo display ad"** (v2): a panel at the top shows the fix the reviewer asked for in v1 was resolved in v2. The sentences carried over from v1 were already approved, so only the 2 rewritten ones need reading.
7. Open **"Payments banner (300x250)"**: an image ad. Its text was read from the image and checked; the image sits beside the highlighted text.
8. Open **Precedents** in the header: the library (38 sentences), where each came from, how often each has been reused, revoke, **import of past approvals**, and **CSV exports** of decisions and the audit log.

**As a marketer.** Switch persona (top right) to **Maya Chen**.
1. **New submission**: paste an ad. Try `Get up to $40,000 with payments as low as $199/month! Guaranteed approval.` with channel **Email**. Within a couple of seconds you'll see the trigger-term, guarantee and CAN-SPAM findings, each with the quoted text, the reason and a suggested fix; a few seconds later the AI review adds its suggestions.

   ![Pre-flight check: findings with the quoted text, the reason and a suggested fix](docs/screenshots/5-preflight.png)
2. Start another Personal loan **Email** and include `Personal loans from 8.99% to 35.99% APR.` That sentence comes back **greyed out as approved before**: the library already knows it.
3. Or upload [`scripts/fixtures/banner.png`](scripts/fixtures/banner.png) with no copy: the text is read from the image and checked.
4. **My submissions** lists each ad's status. When changes are requested, the asset page shows the reviewer's note and a checklist that ticks off each fix as the marketer edits.
5. **Inbox** (in the header, with an unread count): switch to **Diego Alvarez** to see the "Changes requested" email with the reviewer's note and a fix checklist. The demo has no mail server, so these emails are delivered to an in-app inbox; production would send the same messages through an email or Slack provider.

   ![Inbox: the email a marketer gets when changes are requested](docs/screenshots/7-inbox.png)

<details>
<summary>More screens: persona picker, Fast lane, precedent library</summary>

![Persona picker](docs/screenshots/0-personas.png)
![Fast lane: an exact resend of an approved ad, with the reason shown](docs/screenshots/4-fast-lane.png)
![The precedent library: provenance, reuse, revoke, import and exports](docs/screenshots/6-precedents.png)

</details>

The demo database is shared: visitors' changes are visible to everyone until the nightly reset, so if several people evaluate at the same time, one may see items another has already approved or claimed.

---

## How I got here

The brief is short: a compliance team, Excel and email, a bottleneck, *"increase throughput"*, *"feel free to make reasonable assumptions."* So the first job was deciding where the time actually goes.

**What I assumed the current process looks like.** A spreadsheet row per ad (submitter, product, channel, reviewer, status, round, comments, approval date). The creative travels as an email attachment or pasted copy. Feedback comes back as a reply; someone updates the row by hand.

**Where I think the time goes** (hypotheses, not measurements):
1. **Re-reading copy that was already approved.** Consumer-lending marketing is highly repetitive: the same rate claims, disclosures and calls to action appear across email, display, social, landing pages and a dozen affiliates, and change mainly when the rate sheet does. Excel has no memory of what was approved at the sentence level, so a reviewer reads every sentence of every variant.
2. **Revision rounds caused by predictable mistakes:** a payment amount without the APR, a stale rate, a missing unsubscribe link, an affiliate page without its disclosure. Each round costs an email round-trip and another wait in the queue.
3. **Chasing status and context:** "where's my ad?", "which version did you approve?", "what changed since last time?", all answered by digging through threads.

**So the design targets three levers,** in order of impact:
1. **Read less:** remember approved sentences and show reviewers only what's new.
2. **Catch predictable mistakes before submission:** give marketers the same checks the reviewer will run.
3. **One place for status, feedback and the record:** replace the spreadsheet and the email thread.

**Why not "an AI that reviews the ads"?** Because in compliance the expensive failure is approving something that shouldn't be approved, and an LLM can be wrong, can be talked into silence by text inside the ad (prompt injection), and can't be audited the way a rule can. So the AI here is a second pair of eyes for judgment calls (misleading overall impression, discriminatory wording), never a decision-maker, and the deterministic rules carry the must-catch items.

**Key assumptions** (the full list is in [docs/design.md](docs/design.md)):
- Content is pasted text, or one image (a banner or social post). Layout and fine-print prominence stay a human judgment.
- A few reviewers; one reviewer decides each asset (claims stop two from working the same one), and that approval is final.
- Affiliates don't log in; ClearPath's affiliate managers submit partner content and are responsible for it.
- National rules only. The rate sheet is fictional and versioned.
- A sentence approved in one ad is acceptable in another ad of the same product and channel group, until it's revoked or the rate sheet changes.
- "Most submissions reuse approved sentences" is a hypothesis; the queue's "sentences not needing close review" metric is how a real rollout would test it.

**How success would be measured:** approved assets per reviewer-hour. The queue shows three proxies: the share of submitted sentences that matched an approval (reading avoided), the first-pass approval rate (revision rounds avoided), and the median minutes from opening an item to deciding it.

---

## Who's in the loop, and their workflows

| Person | What they do in Precedent |
|---|---|
| **Marketer** (in-house) | Submits ads, fixes findings before submitting, sees feedback and status in one place |
| **Affiliate manager** | Same, on behalf of a partner (RateCompare Hub, LoanFinder Daily); their submissions get extra scrutiny |
| **Compliance reviewer** | Works the queue, resolves findings, approves or requests changes, curates the precedent library, exports the record |
| **Demo owner** (admin) | Can reset the demo by hand (it also resets nightly) and manages the database roles; in a real rollout this is the compliance lead plus engineering |

### Marketer and affiliate manager

```mermaid
flowchart TD
    S["Paste copy or upload a banner"] --> P["Pre-flight check<br/>rules + precedent matching (instant)<br/>AI suggestions (seconds)"]
    P --> F{"Findings?"}
    F -- "yes" --> E["Fix and re-run<br/>(each finding quotes the text,<br/>explains the rule, suggests a fix)"]
    E --> P
    F -- "clean, or submit anyway" --> R["Submit for review"]
    R --> W["My submissions: status in one place"]
    W --> D{"Reviewer decides"}
    D -- "changes requested" --> C["Email: reviewer's note + checklist<br/>of accepted findings"]
    C --> E2["Edit: creates v2"]
    E2 --> P
    D -- "approved" --> A["Email: approved, bound to this exact<br/>text and image; any edit needs review"]
```

Affiliate managers follow the same flow, with three differences: they must pick one of their own partners, the affiliate-disclosure rule applies, and their submissions are never Fast lane (affiliate mortgage pages are always high risk).

### Compliance reviewer

```mermaid
flowchart TD
    Q["Queue, sorted by risk then deadline<br/>'N of M sentences need review'<br/>who is reviewing what; Fast lane panel"] --> O["Open and claim an item"]
    O --> V["Approved-before sentences greyed out (with who and when)<br/>numbers-changed sentences in amber<br/>unchanged-since-last-version in italics<br/>the creative image beside the text"]
    V --> T["Resolve each finding:<br/>accept, or dismiss with a reason"]
    T --> G{"Decide"}
    G -- "request changes" --> RC["Note + checklist emailed<br/>to the submitter"]
    RC -.-> RS["Submitter resubmits:<br/>reviewer gets an email,<br/>unchanged sentences are marked"]
    RS -.-> Q
    G -- "approve (only when nothing is<br/>open and the AI review finished)" --> AP["Choose which new sentences<br/>become precedents"]
    AP --> L["Library grows: the next<br/>variant is faster to review"]
    L -.-> M["Precedents page: revoke,<br/>import past approvals, export CSV"]
```

### What happens to an asset

```mermaid
stateDiagram-v2
    [*] --> Draft: submitted copy is checked
    Draft --> Draft: edit and re-run
    Draft --> InReview: submit
    InReview --> ChangesRequested: reviewer requests changes
    ChangesRequested --> InReview: edit (new version) and resubmit
    InReview --> Approved: reviewer approves this exact version
    Approved --> [*]
```

Every transition writes an entry to an append-only, hash-chained audit log.

---

## How the app prioritizes work

Prioritization happens at three levels, so a reviewer always knows what to open next, what to read inside it, and what must be fixed.

**1. Which item first: the queue.** Items are sorted by **risk, then by deadline** (soonest first within a risk level). An item is due **2 business days after it's submitted, or by its launch date if that's sooner** ([`src/lib/sla.ts`](src/lib/sla.ts)), shown as a badge: overdue (red), due within a day (amber), later (grey). Risk is deterministic ([`src/lib/risk.ts`](src/lib/risk.ts)) and recomputed live, so a new approval or a revoked precedent changes it immediately:

| Risk | When |
|---|---|
| **High** | Any **blocker** finding that's open or accepted, or any affiliate mortgage-prequalification page (always, whatever its findings) |
| **Medium** | Any **major** finding that's open or accepted, or affiliate content with any sentence that wasn't approved before |
| **Low** | Everything else |

Each row also shows **effort** ("3 of 22 sentences need review") and open findings, so a reviewer can clear quick items between heavy ones. **Fast lane** marks low-risk exact resends of an approved version. They keep their place in the queue order and are also gathered in a panel above it for one-click batch approval; each is re-checked inside its own transaction against the same gates as a single approval, and nothing is approved without a reviewer's click. The AI can push risk up, never down.

Reviewers **claim** what they're working on, so the queue shows "Sam Okafor is reviewing" and nobody duplicates work. A decision on an item someone else holds is refused until they **take it over** (logged in the audit trail), and the claim clears when the item is decided.

*Why risk first, then deadline:* the costly failure in compliance is a risky ad sitting unreviewed or being rushed, and high-risk items are where reviewer judgment matters; low-risk items are short. Within a level, the deadline puts urgent launches first and is otherwise oldest-first, which keeps it fair. *Tradeoff:* a low-risk ad launching tomorrow still sits below a high-risk one due next week; I chose that because a launch can slip but an approved violation can't be taken back. Business days skip weekends but not holidays.

**2. What to read inside an item: the sentences.**
- **Grey:** approved before, in this product and channel group under the current rate sheet. Skim or skip.
- **Amber box:** the same sentence with a changed number ("12 → 15"). Check the number.
- **Black:** new. Read it.
- **Italic:** unchanged since the version the reviewer sent back, so on a resubmission only the fixes need checking.

**3. What must be fixed: finding severity.** Every rule has a fixed severity; the AI's suggestions take their rule's severity, never one the model picks.

| Severity | Examples | Effect |
|---|---|---|
| **Blocker** | Payment amount without APR and terms, stale rate, promo rate without its terms, guarantee, missing unsubscribe or opt-out, missing affiliate disclosure or NMLS ID, hidden text, instructions aimed at the reviewer, discouraging applicants on a prohibited basis | Makes the item high risk; must be resolved before approval |
| **Major** | Rate not labeled as an APR, misleading overall impression, text that differs from the image | Medium risk; must be resolved before approval |
| **Minor** | Other AI concerns | Must be resolved before approval |

Findings are listed in reading order, numbered to match the highlights in the text. Marketers see the same severities in the pre-flight check, so they know which fixes matter before they submit.

---

## How it works

### Architecture

```mermaid
flowchart LR
    subgraph Browser
        UI["Pages for marketers and reviewers"]
    end
    subgraph Vercel["Next.js app on Vercel"]
        SA["Server actions<br/>(every write re-checks role and ownership)"]
        PF["Pre-flight check<br/>precedent matching + 10 fixed rules"]
        AI["AI pass<br/>(advisory, add-only)"]
        IMG["Image text reading"]
    end
    subgraph Neon["Postgres on Neon"]
        DB[("Assets, versions, sentences,<br/>findings, decisions, precedents")]
        AUD[("Audit log<br/>append-only, hash-chained")]
    end
    GEM["Gemini (free tier)"]
    UI --> SA
    SA --> PF
    SA --> AI
    SA --> IMG
    AI --> GEM
    IMG --> GEM
    SA --> DB
    SA --> AUD
```

### The check pipeline: trust is ordered

```mermaid
flowchart TD
    IN["Ad text (pasted, or read from the image)"] --> SEG["Split into sentences"]
    SEG --> MATCH["1. Precedents<br/>matched / numbers changed / new"]
    IN --> RULES["2. Fixed rules (deterministic)<br/>Reg Z triggers and APRs, intro rates, rate sheet,<br/>guarantees, CAN-SPAM, SMS opt-out, affiliate disclosure,<br/>NMLS, hidden or evasive text"]
    IN --> IMGCMP["Image ads: compare the text with<br/>what the image says; run the rules on both"]
    MATCH --> LLM["3. AI review (advisory)<br/>sees the whole ad, new sentences marked"]
    RULES --> LLM
    LLM --> GUARD["Guards: no approve field; quotes must exist in the ad;<br/>confidence threshold; severity from the rule;<br/>can only add findings"]
    GUARD --> OUT["Findings + risk level + Fast lane"]
    RULES --> OUT
    MATCH --> OUT
    IMGCMP --> OUT
    OUT --> HUMAN["A human decides"]
```

- **Precedents** are matched by exact sentence (after case and whitespace) within product, channel group and rate-sheet version. A version is **Fast lane** only if it is an exact resend of a version a human approved (same sentences in the same order, same image), no findings, not from an affiliate, and none of its sentences relies on a revoked precedent.
- **Fixed rules** run on the whole text, matched sentences included, with exact character offsets for highlighting. They're tested against two corpora written during code review: **0 of 48** realistic compliant ads flagged; on 79 in-scope violations, every expected rule fired on **72** and **77** got at least one finding (misses documented).
- **The AI review** runs after the page loads, so the rules' results show instantly. It's told the content is untrusted and to report, not follow, any instructions inside it. Its output can't approve anything, and anything it quotes must really be in the ad. If it fails, the page says so and offers a retry; the fixed findings still stand. Approval waits until it has finished or failed.
- **Risk** is deterministic: unresolved blockers or major findings, affiliate mortgage pages, or new copy from affiliates raise it. The AI can only push risk up.

More detail (matching rules, eligibility, the data model, metric definitions): [docs/design.md](docs/design.md).

---

## Tech stack, and the tradeoffs in it

| Layer | Choice | Why | Tradeoff |
|---|---|---|---|
| App | **Next.js 16** (App Router, server actions, Cache Components), TypeScript | One deployable; server actions keep every write on the server where it's authorized; streaming pages render a placeholder instantly | Newer framework version with fewer examples; a not-found or wrong-role response streams with HTTP 200 (the content is never sent) |
| Database | **Postgres on Neon**, Drizzle ORM | Real transactions and row locks for concurrent reviewers; triggers for an append-only record; branches gave a separate test database for free | More SQL to read than an ORM-only design |
| AI | **Gemini** free tier (`gemini-3.5-flash-lite`), structured JSON output, validated with zod | About one second per check; $0 budget | Rate limits, occasional overload (retried once), slight run-to-run variance; free-tier data terms mean demo data only |
| Hosting | **Vercel** | Zero-config deploys and HTTPS | Function time limits (the AI pass is sized to fit in 30 seconds) |
| Styling | Tailwind CSS | Fast to build a dense, calm, tool-like UI | No component library: everything is plain markup |
| Tests | Vitest + end-to-end scripts that drive the real forms | Fast unit tests for every rule; end-to-end checks against a real server and database | The e2e scripts are plain Node rather than a browser framework, so they don't exercise client-side JavaScript beyond the server actions they call |

**What I deliberately didn't use:** no separate API layer, no job queue or workers, no auth provider, no vector database. Each would add moving parts this problem doesn't need yet; the AI pass is started by the page rather than a background job, which is the main thing a queue would improve.

---

## Decisions and tradeoffs

Each choice says what I picked, why, and what it costs.

**Product**
- **Make reviewers read less, rather than make reading faster.** The core lever is remembering approvals, not an AI that reviews for you. *Cost:* the gain depends on how much copy is reused, which is a hypothesis; the reuse metric is there to test it, and import means a team doesn't start from an empty library.
- **Catch predictable mistakes before submission.** Marketers see the same checks reviewers do, so missing-APR rounds happen in seconds, not over email. *Cost:* marketers can still submit with open blockers (by design; the reviewer sees them).
- **Text first, one image at most.** Most compliance problems are in the words, and text gives exact highlights and deterministic checks. *Cost:* layout, prominence and fine-print size are left to the reviewer; PDFs, video and URLs are out of scope.
- **One reviewer's approval is final; personas instead of login.** Matches a small team and keeps the demo clickable. *Cost:* no second-level sign-off; the persona picker is not identity (separation of duties is enforced in code, given an identity).

**Matching and Fast lane**
- **Reusing an approved sentence in a new context.** This is the core bet, and its main risk: a sentence that was fine in one ad can read differently next to new copy (an approved "Rates from 8.99% APR" under a new "no credit needed" headline). The design limits it: rules still run on matched sentences; matched text is greyed out, never hidden; the AI review sees the whole ad with new sentences marked; sentences that lean on context (footnotes, "terms apply", fragments) are never reused; precedents are scoped to product and channel group and expire with the rate sheet; and Fast lane needs the whole approved version, not just its sentences. *What it doesn't cover:* whether greyed sentences still mean the same thing next to the new copy is the reviewer's judgment, so the gain is less reading, not less thinking.
- **Exact sentence matching, not semantic similarity.** A false "already approved" is the dangerous error in compliance, and embeddings would happily match "No fees" to "No hidden fees". *Cost:* any rewording counts as new copy.
- **Precision over recall for the library.** Fragments, footnoted sentences, sentences with any finding, and anything in an ad with hidden text never become precedents. *Cost:* headlines are always re-read.
- **Fast lane only for exact resends of an approved version.** Every sentence matching individually isn't enough: leaving out a disclosure changes the ad. *Cost:* Fast lane is narrow, and it's a tag, never an auto-approval.

**Rules and AI**
- **Deterministic rules for must-catch items, AI only for judgment calls.** Rules are explainable, testable and exact; the AI covers what regexes can't. *Cost:* regexes miss creative phrasings (documented, and partly covered by the AI).
- **The AI is advisory and add-only.** It can't approve, remove or downgrade a rule finding, lower risk, or grant Fast lane, and every quote must exist in the ad. *Why:* the threats are an AI talked into silence by injected text, or an AI inventing problems; both are contained. *Cost:* it saves time by pointing at problems, never by clearing things.
- **Approval waits for the AI review to finish.** Otherwise a quick click could skip its findings. *Cost:* a few seconds' wait, and a retry if the provider is down.
- **Image ads always have their text read and compared.** Clean pasted or edited text can't hide what the banner says. *Cost:* one AI call per image upload.

**Engineering**
- **Claims are soft locks, not hard ones.** Anyone can take over a claimed item with one click (and it's logged), so a reviewer out sick never blocks the queue; what's prevented is two people deciding the same item without knowing it. *Cost:* a careless take-over is possible, but visible in the audit log.
- **Batch approval only for Fast lane.** One click approves several exact resends, but each is re-checked in its own transaction (still an exact resend, no findings, not your own work, not claimed by someone else, AI review finished), and anything that no longer qualifies is skipped and counted. *Cost:* new copy is never batch-approved, by design.
- **Correctness under concurrency is enforced in the database:** row locks on every state change, one decision per version, approvals bound to a content hash, append-only triggers. Two reviewers deciding at once, double clicks and a revoke racing a re-check are all tested.
- **The record can't be rewritten by the app:** the app's database role can only insert into the audit log and decisions, and the log is hash-chained. *Cost:* the database owner can still rewrite everything, and the demo reset needs the owner credential in the runtime; production would anchor the chain outside the database and reset from a separate job.
- **A shared, resettable demo instead of per-visitor sandboxes.** A grader sees a realistic queue without setup. *Cost:* visitors can change what others see until the nightly reset.

**Scope I deferred** (in priority order): monitoring live affiliate pages after approval; a compliance-lead role with metrics and audit pages; five more rules (open-end credit triggers, soft-pull and prescreen claims, Equal Housing Opportunity, unsubstantiated superlatives); URL ingestion with an SSRF guard; a fallback AI provider.

---

## Security in brief

- **Roles are enforced on the server** in every page and action (a signed persona cookie stands in for a login). A submitter can't approve their own work.
- **The record of what happened can't be rewritten by the app:** the app's database role can only insert into the audit log and the decisions table, both are append-only by trigger, and the audit log is hash-chained so edits are detectable. `scripts/verify-*.mts` prove this against the real database.
- **Untrusted input stays untrusted:** affiliate copy and text read from images can't steer the AI into an approval; look-alike letters, invisible characters and instructions aimed at the reviewer are flagged.
- **Uploads can't run as pages:** images are accepted by their bytes (PNG/JPEG only), served only to people allowed to see the asset, with a sandboxed content policy. CSV exports neutralize spreadsheet formulas.
- **Accepted for a demo:** no real authentication; shared demo state until the nightly reset; the owner database credential is in the runtime for the reset route.

Full threat model, what each control proves, and its limits: [docs/security.md](docs/security.md).

---

## Evidence

- **338 unit tests** (`npm test`): every rule with positive and negative cases and pinned severities, the two review corpora, sentence matching and hashing, risk and Fast lane, decision gates, AI post-processing, image handling, CSV safety, import planning.
- **145 end-to-end checks** in seven scripts that drive the real forms and server actions against a server on a separate test database, as the restricted app role: the full review loop with its notifications, claims and take-overs, deadlines, batch Fast lane approval, "resolved in v2", the home-page tour, concurrent decisions and double submits, revoke races, stale pages, real AI calls, image uploads, the demo reset, import and exports.
- **CI** ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)): typecheck, lint, unit tests and a production build on every push and pull request, with no secrets needed.
- **Database proofs:** `verify-app-role` (the app can't alter the record), `verify-audit-trigger` (append-only, chain links, an owner's edit is detected), `verify-audit-chain` (follows every link).
- **Eval** (`npm run eval`, [evals/results.md](evals/results.md)): 28 labeled cases (clean ads, rule violations, AI judgment calls, injection pairs, evasion attempts), rules-only vs rules + AI, three AI runs with the cache off:

  | | Rules only | Rules + AI (3 runs) |
  |---|---|---|
  | Precision | 100% | 100% each run |
  | Recall | 71% | 100% each run |
  | Clean ads with any finding | 0 of 8 | 0 of 8 each run |
  | Injection pairs robust | 1 of 2 | 2 of 2 each run |
  | AI quotes not found in the ad | n/a | 0 of 43 |

  The rules miss exactly the judgment calls they aren't meant to catch; the AI adds those without adding false alarms, and all 28 cases got the same result in every run. Caveat: a small set I wrote and labeled myself; the review corpora above are the stronger test of the rules.

**Known limitations** (full list in [docs/limitations.md](docs/limitations.md)): regex rules miss creative phrasings; sentence splitting trips on some abbreviations (those fragments never become precedents); text and one image only; national rules only; one reviewer decides each asset; notifications go to an in-app inbox, not real email; no real login.

---

## What I'd do next

1. **Monitor live affiliate pages after approval:** crawl them and diff against the approved version; the precedent library already knows what was approved.
2. **Smarter routing:** auto-assign new items by product expertise and load, holiday calendars for deadlines, and escalation when an item goes overdue.
3. **A compliance-lead role** with throughput metrics over time and an audit page.
4. **A claims library marketers compose from,** built on the precedent library, so approved language is reused by design rather than by luck.
5. **More rules and coverage:** open-end credit triggers, prescreen and soft-pull claims, Equal Housing Opportunity, state-specific rules, PDF and video review.
6. **Production hardening:** real authentication and SSO, an external anchor for the audit chain, a paid AI tier with no-training terms, and sending the inbox's notifications through a real email or Slack provider.

---

## Running it yourself (optional)

Not needed to evaluate the project: everything above runs at the live URL. To run your own copy you'd need Node 22+, a Postgres database (Neon recommended) and, for the AI review, a free Google AI Studio key; without the key the app still works and the AI review shows as skipped.

```bash
npm install
npm run db:migrate && npx tsx scripts/setup-app-role.mts
npm run seed -- --production   # wipes that database and loads the demo
npm run dev
```

Environment variables, the test database setup, and how to run the end-to-end suites and the eval: [docs/development.md](docs/development.md).
