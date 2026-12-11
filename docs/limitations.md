# Known limitations

**Precedent matching**
- Sentence splitting breaks after abbreviations ("Inc. Apply", "U.S. residents"). It breaks the same way every time, so hashing stays consistent; such fragments are never stored as precedents.
- Matching is per sentence. Fast lane requires a whole approved version, but a reviewer still sees individually matched sentences greyed out inside new copy, and judges the overall impression.
- Any change in wording, including punctuation, makes a sentence new. That only ever causes a miss, never a false match.
- Precedents don't carry across channel groups or products, and a rate-sheet change resets all of them.
- When several precedents share a template, the first one loaded is shown as the reference.

**Rules** (regex heuristics: English, text only, national)
- `REGZ_CLOSED_TRIGGER` looks for a stated APR and repayment terms anywhere in the asset, not next to the trigger, and reports only the first trigger. It doesn't check that the APR matches the payment example.
- `REGZ_INTRO_RATE` treats any APR below the card's purchase-APR minimum (or "0% interest") as promotional, and needs the intro label and duration in the promo's own sentence.
- `RATE_SHEET_MISMATCH` checks APR values and a card's intro period, not loan amounts, terms or fees. The card rate sheet has no penalty or cash-advance APR, so a real one would be flagged.
- Presence checks (unsubscribe, postal address, "ClearPath" in SMS, affiliate disclosure, company name and NMLS) can't judge placement, prominence, whether a link works, or whether an address is real.
- Known misses from the violating corpus: a guarantee written entirely in styled letters, look-alike letters or with invisible characters inside the word is caught as `HIDDEN_TEXT` but not also named as a guarantee; a rate written in superscript digits isn't read as a number; "Interest rate 9.99% (APR shown at checkout)" isn't flagged because "APR" is in the same sentence.
- Out of scope for fixed rules (left to the AI review or a human): leetspeak and letter-spaced words, promos with no rate number ("No interest until 2028"), sarcastic or negated disclosures, brand impersonation through a URL, prominence and layout.
- Rules not implemented yet: open-end credit triggers, prequalification and soft-pull claims, FCRA prescreen ("pre-approved"), Equal Housing Opportunity, unsubstantiated superlatives ("lowest rates"). The AI review can flag some of these as a misleading impression.

**Images**
- One image per asset, and it can't be replaced on a later version: a corrected banner is a new submission.
- Text extraction is an AI call: it can misread small or stylized text (in testing, 4px fine print misread a rate), so the text is labeled "read from the image" and the reviewer is asked to check it against the image. If reading fails, is rate-limited, or the AI pass is switched off, the submitter is asked to paste the copy; with a pasted deck, the reviewer is told the image's own text wasn't compared. Extraction results aren't cached.
- The image-text comparison is word-based: a few missing words are tolerated as OCR noise, so very small differences can slip through.
- Findings are highlighted in the text, not drawn on the image.

**Workflow**
- The `rate_limits` table keeps one row per IP per minute and is never cleaned up; off Vercel, the IP comes from headers a client could set (the global and daily caps still hold).
- No reject decision, comments, queue filters or keyboard shortcuts. Notifications are delivered to an in-app inbox; nothing is emailed.
- Deadlines skip weekends but not holidays, and are computed in UTC. Claims are soft: anyone can take over (logged), and nothing auto-assigns new items.
- The "New feedback" badge clears when the submitter opens the asset.
- "Seen" records (inbox read, feedback badge cleared, review opened) are written by the browser once a page is actually shown, so Next's background prefetches don't count as visits. Without JavaScript, only the inbox's **Mark all as read** button records anything, and review opens aren't recorded.
- **HTTP status codes while streaming:** pages render inside Suspense boundaries, so a not-found page or an in-page redirect (for example, the wrong role for a page) arrives with HTTP 200 and the 404 page or a client-side redirect. Requests with no valid cookie get a real 307 from `src/proxy.ts`.
- **Log noise:** the first database connection opened inside a server action makes Next log a "blocking-prerender-crypto" error, because the Neon driver generates random bytes for its WebSocket handshake. The request succeeds; nothing reaches the user.

**AI review**
- The model's answers aren't fully deterministic, even at temperature 0: the same ad can get slightly different suggestions on different runs. Answers are cached by exact prompt, so re-checking unchanged copy is stable, and AI findings are only ever suggestions a reviewer accepts or dismisses.
- The free-tier model is sometimes briefly overloaded (HTTP 503). Each call is retried once after a short pause; if it still fails, the page shows "AI review unavailable" with a Retry button and the fixed-rule findings stand.
