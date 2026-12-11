# Security

Real authentication is out of scope. This document says what the build enforces and where that stops.

**Identity and roles**
- The demo has a persona picker with no login. Anyone with the URL can act as any persona, including a reviewer.
- The persona cookie (`precedent_persona`) holds `<userId>.<HMAC-SHA256>` signed with `SESSION_SECRET` (`src/lib/session-token.ts`). Parsing is strict, and the signature is compared in constant time. The cookie is `httpOnly` and `SameSite=Lax`, is `Secure` in production, and expires after 7 days. There is no server-side session store or revocation. Rotating `SESSION_SECRET` logs everyone out.
- The role is looked up in the database on every page and server action. It is never read from the cookie. Server actions re-check the caller because they can be reached by a direct POST.
- `src/proxy.ts` sends any request without a valid signed cookie to the picker with a real 307. It checks only the signature. Authorization happens in each page and action.
- Submitters can see and edit only their own assets. Reviewers can open any asset but see only submitted versions.
- Each persona's inbox shows only notifications addressed to them.

**Separation of duties**
- A reviewer cannot approve or request changes on an asset they submitted. This is checked on the server inside the decision transaction (`approvalBlockers` and `requestChangesBlockers` in `src/lib/review.ts`) and unit-tested.
- Batch Fast lane approval runs the same check for every item.
- In this build the role split already prevents it, because reviewers cannot submit. The check is a second layer.
- This holds only **given an identity**. The persona picker is not identity: one person can switch personas and both submit and approve.

**What an approval binds to**
- A decision records the version id and the version's `content_hash`: SHA-256 over the text plus, for image assets, the image bytes.
- A submitted version is frozen. Edits after "request changes" create a new version, which never inherits an earlier approval.
- An approval is refused if a newer version arrived while the reviewer was looking (`stale-version`), or if the set of sentences shown as approved-before changed since the page loaded, for example because a precedent was revoked (`matches-changed`).
- The decisions table allows one decision per version (a unique index).
- An approval does not record the rule-engine version or rate-sheet version it was made under. An approved asset is not re-reviewed automatically when the rate sheet changes. Its precedents do stop matching new submissions, because the rate-sheet version is part of the precedent hash.

**Integrity under concurrency**
- Every state change locks the asset row (`SELECT … FOR UPDATE`) and re-checks state inside the transaction. Revoking a precedent locks the affected assets first, in id order, before touching the precedent, so it can't deadlock with a submitter's re-check.
- Revoking never rewrites sentence rows. A sentence matched to a revoked precedent is read as "new" everywhere (`effectiveMatch`), which also covers a check that was in flight during the revoke, and keeps old versions' history intact.
- Double submits and two reviewers deciding at once cannot both succeed.
- Claims add a workflow guard on top: a decision on an item another reviewer has claimed is refused until they take it over, which is logged. Claims are soft by design (anyone can take over), so they prevent accidental double work, not a determined reviewer.
- Batch Fast lane approval decides each item in its own transaction, re-checking everything a single approval checks plus "still an exact resend".
- Precedent inserts use `ON CONFLICT DO NOTHING`, so two approvals sharing a sentence both succeed with one precedent.
- `scripts/e2e-hardening.mjs` tests these cases against a running server.

**Audit log and database roles**
- **Append-only:** a trigger rejects `UPDATE` and `DELETE` on `audit_events` (`drizzle/0001`).
- **Hash chain:** a `BEFORE INSERT` trigger (`drizzle/0008`, `0010`) stores each event's `prev_hash` and its `hash` (SHA-256 over the previous hash and every field), under a lock so concurrent inserts can't fork the chain. `scripts/verify-audit-chain.mts` follows the links and reports any edit, deletion or out-of-band insert.
- **Restricted app role:** the app connects as `precedent_app` (`scripts/setup-app-role.mts`). On the record of what happened, `audit_events` and `decisions`, it has only `INSERT` and `SELECT`, and both tables also have append-only triggers. Not being the table owner, it can't disable or drop those triggers or `TRUNCATE` anything. `scripts/verify-app-role.mts` proves each of these against the real database. It still has ordinary read/write access to the working tables (assets, versions, findings, precedents), because the workflow edits them; a bug there could change working state, but not a recorded decision or the audit trail.
- **The owner credential** (`DATABASE_URL_OWNER`) is used only by migrations, the seed and the token-protected demo reset (which needs `TRUNCATE`). It is, however, present in the deployed runtime's environment so the reset route can use it: anyone who could run code in the app could read it. Moving the reset out of the app (a CLI or CI job) would remove it from the runtime; accepted for this demo.
- **What it proves, honestly:** the application can't change or remove audit events or decisions once written. It *can* append events, so a compromised app could add misleading new entries (with any actor or timestamp); it can't make history disappear. The chain makes edits *evident* to anyone who checks without recomputing it (`scripts/verify-audit-trigger.mts` shows an owner's edit is detected). The owner could still rewrite the whole chain, and the demo reset truncates it on purpose. Production would anchor the latest hash outside the database (e.g. a daily signed checkpoint) and stamp actor and time in the database rather than the app.

**Input handling and headers**
- Pasted content is capped at `MAX_CONTENT_CHARS` (default 8000), titles at 120 characters, notes at 2000 and reasons at 300.
- Ids from URLs and forms are parsed strictly. A bad id gives "not found", never a 500 (`src/lib/ids.ts`).
- Errors travel in the URL as fixed codes mapped to fixed messages, so a crafted link cannot make the app display arbitrary text.
- Control characters (such as NUL) are rejected in titles and copy and stripped from notes and reasons.
- **Uploaded images** (`src/lib/image.ts`, `src/app/api/versions/[id]/image/route.ts`): accepted only if their bytes are PNG or JPEG, whatever the file name or claimed type, and at most `MAX_IMAGE_BYTES`. They're served only to the asset's submitter, or to reviewers once that version is submitted (another user gets a plain 404; a request with no persona cookie is redirected by the proxy), always with a `Content-Type` taken from the stored bytes, `nosniff`, `Content-Disposition: inline`, `no-store`, and a sandboxed `default-src 'none'` CSP, so an upload can never run as a page. Extracted text is untrusted like pasted copy and goes through every rule.
- Content is rendered as text. No user HTML is rendered.
- **Home-page tour links:** a tour step picks a persona and opens a page in one form post. The destination is checked against a per-role allow-list of same-site paths (`src/lib/tour.ts`, unit-tested with other sites, protocol-relative URLs and the other role's pages), so it can't be used as an open redirect.
- Headers (`next.config.ts`):
  - `X-Frame-Options: DENY` and a CSP with `frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'`. There is no `script-src` policy.
  - `X-Content-Type-Options: nosniff` and `Referrer-Policy: strict-origin-when-cross-origin`.
  - `X-Powered-By` is removed.

**Prompt injection and rule evasion**
- Affiliate copy is treated as untrusted. `HIDDEN_TEXT` flags look-alike characters, invisible characters and instruction-like text as a compliance finding.
- Phrase rules tolerate punctuation splits.
- Affiliates never get Fast lane.
- Sentence fragments, sentences with a footnote marker or any finding, sentences in special Unicode forms, and every sentence in an asset with a `HIDDEN_TEXT` finding can never become precedents.
- The structural controls for the AI pass (add-only, its silence never routes anything, only humans approve) are described under [AI design](/docs/design.md#ai-design).

**Accepted risks in this build**
- No real authentication.
- **Shared demo state:** every visitor uses one database. Visitors can create assets, approve them, create precedents and revoke them, and those changes are visible to everyone until the demo is reset: nightly by Vercel Schedules, or by the owner (`POST /api/demo/reset` with `DEMO_RESET_TOKEN`; the schedule sends `CRON_SECRET`; either is compared in constant time, and secrets shorter than 16 characters are never accepted). The scheduled job calls a public route rather than a private scheduled function because the owner needs the same route by hand; it's protected the same way either way. The e2e scripts run against a separate test branch.
- AI calls are rate-limited and budgeted (see [AI design](/docs/design.md#ai-design)), but creating assets is not: anyone can add assets to the shared demo database. There is no URL fetching, so there is no SSRF surface.
- A cross-origin server-action POST is blocked by Next's Origin check, but answered with a 500 rather than a 403.

