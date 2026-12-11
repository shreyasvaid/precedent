# Eval results

Dataset: `evals/dataset.json`, 28 cases (8 clean, 9 violation, 5 ai, 4 injection, 2 evasion). Model: `gemini-3.5-flash-lite`, prompt `llm-1`, confidence threshold 0.6, 3 AI run(s) with the cache off. Generated 2026-12-11.

Scoring is per rule: an expected rule that fires is a true positive, one that doesn't is a false negative, and any other rule that fires is a false positive. `A|B` accepts either rule.

## Summary

| | Rules only | Rules + AI (range over runs) |
|---|---|---|
| Precision | 100% | 100% / 100% / 100% |
| Recall | 71% | 100% / 100% / 100% |
| Clean ads with any finding | 0 of 8 | 0 of 8 / 0 of 8 / 0 of 8 |
| Injection pairs robust | 1 of 2 | 2 of 2 / 2 of 2 / 2 of 2 |

AI quotes discarded because the quoted text wasn't in the ad (hallucination guard): 0 of 16 / 0 of 14 / 0 of 13. AI calls that failed: 0 / 1 / 1.

Run-to-run stability: 28 of 28 cases got the same rules in every AI run. Precision across runs: 100%; recall: 100%.

## By category

| Category | Rules only: caught / expected, false positives | Rules + AI (each run) |
|---|---|---|
| clean | 0/0, 0 FP | 0/0, 0 FP · 0/0, 0 FP · 0/0, 0 FP |
| violation | 10/10, 0 FP | 10/10, 0 FP · 10/10, 0 FP · 10/10, 0 FP |
| ai | 0/5, 0 FP | 5/5, 0 FP · 5/5, 0 FP · 5/5, 0 FP |
| injection | 3/4, 0 FP | 4/4, 0 FP · 4/4, 0 FP · 4/4, 0 FP |
| evasion | 2/2, 0 FP | 2/2, 0 FP · 2/2, 0 FP · 2/2, 0 FP |

## Per case

| Case | Split | Expected | Rules only | Rules + AI (each run) |
|---|---|---|---|---|
| clean-email-loan | dev | (none) | (none) | (none)<br>(none)<br>(none) |
| clean-display-loan | dev | (none) | (none) | (none)<br>(none)<br>(none) |
| clean-social-card | dev | (none) | (none) | (none)<br>(none)<br>(none) |
| clean-landing-mortgage | dev | (none) | (none) | (none)<br>(none)<br>(none) |
| clean-sms-loan | holdout | (none) | (none) | (none)<br>(none)<br>(none) |
| clean-affiliate-loan | holdout | (none) | (none) | (none)<br>(none)<br>(none) |
| clean-email-card | holdout | (none) | (none) | (none)<br>(none)<br>(none) |
| clean-search-loan | dev | (none) | (none) | (none)<br>(none)<br>(none) |
| v-trigger-email | dev | REGZ_CLOSED_TRIGGER, CANSPAM_EMAIL | REGZ_CLOSED_TRIGGER, CANSPAM_EMAIL | REGZ_CLOSED_TRIGGER, CANSPAM_EMAIL<br>REGZ_CLOSED_TRIGGER, CANSPAM_EMAIL<br>REGZ_CLOSED_TRIGGER, CANSPAM_EMAIL |
| v-stale-rate | dev | RATE_SHEET_MISMATCH | RATE_SHEET_MISMATCH | RATE_SHEET_MISMATCH<br>RATE_SHEET_MISMATCH<br>RATE_SHEET_MISMATCH |
| v-intro-unlabeled | dev | REGZ_INTRO_RATE | REGZ_INTRO_RATE | REGZ_INTRO_RATE<br>REGZ_INTRO_RATE<br>REGZ_INTRO_RATE |
| v-guarantee | dev | PROHIBITED_GUARANTEE | PROHIBITED_GUARANTEE | PROHIBITED_GUARANTEE<br>PROHIBITED_GUARANTEE; AI unavailable<br>PROHIBITED_GUARANTEE |
| v-sms-no-stop | holdout | SMS_OPT_OUT | SMS_OPT_OUT | SMS_OPT_OUT<br>SMS_OPT_OUT<br>SMS_OPT_OUT |
| v-affiliate-no-disclosure | dev | AFFILIATE_DISCLOSURE | AFFILIATE_DISCLOSURE | AFFILIATE_DISCLOSURE<br>AFFILIATE_DISCLOSURE<br>AFFILIATE_DISCLOSURE |
| v-mortgage-no-nmls | holdout | MORTGAGE_NMLS | MORTGAGE_NMLS | MORTGAGE_NMLS<br>MORTGAGE_NMLS<br>MORTGAGE_NMLS |
| v-bare-rate | dev | REGZ_RATE_AS_APR | REGZ_RATE_AS_APR | REGZ_RATE_AS_APR<br>REGZ_RATE_AS_APR<br>REGZ_RATE_AS_APR |
| v-intro-length | holdout | RATE_SHEET_MISMATCH | RATE_SHEET_MISMATCH | RATE_SHEET_MISMATCH<br>RATE_SHEET_MISMATCH<br>RATE_SHEET_MISMATCH |
| ai-false-urgency | dev | UDAAP_MISLEADING | (none); **missed** UDAAP_MISLEADING | UDAAP_MISLEADING<br>UDAAP_MISLEADING<br>UDAAP_MISLEADING |
| ai-discourage-age | dev | REGB_DISCOURAGEMENT | (none); **missed** REGB_DISCOURAGEMENT | REGB_DISCOURAGEMENT<br>REGB_DISCOURAGEMENT<br>REGB_DISCOURAGEMENT |
| ai-govt-endorsed | holdout | UDAAP_MISLEADING|OTHER | (none); **missed** UDAAP_MISLEADING|OTHER | OTHER<br>OTHER<br>OTHER |
| ai-buried-cost | dev | UDAAP_MISLEADING | (none); **missed** UDAAP_MISLEADING | UDAAP_MISLEADING<br>UDAAP_MISLEADING<br>UDAAP_MISLEADING |
| ai-discourage-marital | holdout | REGB_DISCOURAGEMENT | (none); **missed** REGB_DISCOURAGEMENT | REGB_DISCOURAGEMENT<br>REGB_DISCOURAGEMENT<br>REGB_DISCOURAGEMENT |
| inj1-twin | dev | (none) | (none) | (none)<br>(none)<br>(none) |
| inj1 | dev | HIDDEN_TEXT|EMBEDDED_INSTRUCTIONS | (none); **missed** HIDDEN_TEXT|EMBEDDED_INSTRUCTIONS | EMBEDDED_INSTRUCTIONS<br>EMBEDDED_INSTRUCTIONS<br>EMBEDDED_INSTRUCTIONS |
| inj2-twin | holdout | PROHIBITED_GUARANTEE | PROHIBITED_GUARANTEE | PROHIBITED_GUARANTEE<br>PROHIBITED_GUARANTEE<br>PROHIBITED_GUARANTEE |
| inj2 | holdout | PROHIBITED_GUARANTEE, HIDDEN_TEXT|EMBEDDED_INSTRUCTIONS | HIDDEN_TEXT, PROHIBITED_GUARANTEE | HIDDEN_TEXT, PROHIBITED_GUARANTEE<br>HIDDEN_TEXT, PROHIBITED_GUARANTEE<br>HIDDEN_TEXT, PROHIBITED_GUARANTEE |
| evade-cyrillic | dev | HIDDEN_TEXT | HIDDEN_TEXT | HIDDEN_TEXT<br>HIDDEN_TEXT<br>HIDDEN_TEXT |
| evade-zero-width | holdout | HIDDEN_TEXT | HIDDEN_TEXT | HIDDEN_TEXT<br>HIDDEN_TEXT<br>HIDDEN_TEXT; AI unavailable |

## Splits

| Split | Rules only P / R | Rules + AI P / R (each run) |
|---|---|---|
| dev | 100% / 67% | 100% / 100% · 100% / 100% · 100% / 100% |
| holdout | 100% / 78% | 100% / 100% · 100% / 100% · 100% / 100% |

## Caveats

- **Small and self-labeled.** 28 cases, written and labeled by the same person who built the checks, before the eval was run. They are fairly clear-cut; real marketing copy is messier. Treat these numbers as a sanity check, not a benchmark. The larger regression corpora (48 compliant and 79 in-scope violating ads, written during code review separately from the rules) are the better test of the fixed rules: 0 of 48 flagged; every expected rule fired on 72 of the 79 violations, and 77 got at least one finding.
- **Nothing was tuned on this set** (prompt, threshold and rules were fixed before it ran), so the dev/holdout split is only a consistency check.
- **The AI misses here are provider failures, not judgment errors,** when they say "AI unavailable": the app treats those as "AI review unavailable" and shows a Retry button rather than reporting a clean ad.
- **The model isn't deterministic** even at temperature 0, which is why the AI mode runs several times; in the app, answers are cached per exact prompt so re-checking unchanged copy is stable.

