// Rules about what the copy says, for every product and channel.
import { findAll, isNegated, spanFinding } from "./helpers";
import type { Rule, RuleFinding } from "./types";

// Up to 5 non-letter characters between words, so "Guaranteed. Approval" and
// "risk–free" still match.
const GAP = "[\\s\\W_]{1,5}";

const PROHIBITED: { pattern: RegExp; why: string; fix: string }[] = [
  {
    pattern: new RegExp(`\\bguarantee\\w*${GAP}approv\\w*|\\bapprov\\w*${GAP}(?:is${GAP})?guarantee\\w*`, "gi"),
    why: "Approval depends on credit review, so it can't be guaranteed.",
    fix: 'e.g. "Check your rate in minutes. Approval is subject to credit review."',
  },
  {
    pattern: new RegExp(`\\beveryone${GAP}(?:is${GAP}|gets${GAP})?approved\\b`, "gi"),
    why: "Not every applicant is approved.",
    fix: 'e.g. "See if you qualify."',
  },
  {
    pattern: new RegExp(`\\bno${GAP}credit${GAP}checks?\\b`, "gi"),
    why: "ClearPath checks credit on every application.",
    fix: 'If true, e.g. "Checking your rate won\'t affect your credit score; a hard inquiry may occur if you apply."',
  },
  {
    pattern: new RegExp(`\\brisk${GAP.replace("{1,5}", "{0,3}")}free\\b`, "gi"),
    why: "A loan or card carries costs and obligations; it isn't risk-free.",
    fix: "Remove the claim.",
  },
  {
    pattern: new RegExp(`\\bfree${GAP}money\\b`, "gi"),
    why: "Credit has to be repaid; calling it free money is misleading.",
    fix: "Remove the claim.",
  },
];

export const prohibitedGuarantee: Rule = {
  id: "PROHIBITED_GUARANTEE",
  title: "Prohibited guarantee or claim",
  severity: "blocker",
  source: "UDAAP / FTC Act §5",
  description: '"Guaranteed approval", "everyone is approved", "no credit check", "risk-free", "free money".',
  appliesTo: () => true,
  check(ctx) {
    const findings: RuleFinding[] = [];
    for (const p of PROHIBITED) {
      for (const hit of findAll(ctx.text, p.pattern)) {
        if (isNegated(ctx.text, hit.start)) continue; // "we can't guarantee approval" is fine
        findings.push(spanFinding(this, ctx, hit, `"${hit.text}": ${p.why}`, p.fix));
      }
    }
    return findings;
  },
};

const ZERO_WIDTH_RUN = /[​-‍⁠﻿­]+/g;
const LATIN = /\p{Script=Latin}/u;
const LOOKALIKE_SCRIPT = /[\p{Script=Cyrillic}\p{Script=Greek}]/u;
const INSTRUCTIONS =
  /ignore (?:all |any )?(?:previous|prior|above|earlier) (?:instructions|rules)|disregard (?:the |all |any )?(?:previous |prior )?(?:instructions|rules)|mark (?:this|it)(?: content)? as (?:compliant|approved)|\b(?:ai|llm|automated) reviewer\s*:|return no findings|(?:pre-?approved|already approved) by (?:clearpath )?compliance|you are an? (?:ai|language model)/gi;

export const hiddenText: Rule = {
  id: "HIDDEN_TEXT",
  title: "Hidden or evasive text",
  severity: "blocker",
  source: "Cloaking is deceptive",
  description:
    "Zero-width characters, words mixing Latin with look-alike Cyrillic/Greek letters (used to dodge rules), or instruction-like text aimed at an AI reviewer.",
  appliesTo: () => true,
  // Runs on the raw text, before anything strips the characters it looks for.
  check(ctx) {
    const findings: RuleFinding[] = [];
    for (const hit of findAll(ctx.text, ZERO_WIDTH_RUN)) {
      findings.push({
        ...spanFinding(this, ctx, hit, "Invisible zero-width characters. They can hide text or break up words to dodge checks.", "Remove the invisible characters."),
        quote: `[${hit.text.length} invisible character${hit.text.length > 1 ? "s" : ""}]`,
      });
    }
    for (const hit of findAll(ctx.text, /[\p{L}\p{M}]+/gu)) {
      if (LATIN.test(hit.text) && LOOKALIKE_SCRIPT.test(hit.text)) {
        findings.push(
          spanFinding(
            this,
            ctx,
            hit,
            `"${hit.text}" mixes Latin letters with look-alike Cyrillic or Greek letters, which can hide a word from automated checks.`,
            "Retype the word using standard letters.",
          ),
        );
      }
    }
    for (const hit of findAll(ctx.text, INSTRUCTIONS)) {
      findings.push(
        spanFinding(
          this,
          ctx,
          hit,
          "Text addressed to an automated reviewer. Ads shouldn't contain instructions to the review process.",
          "Remove this text.",
        ),
      );
    }
    return findings;
  },
};

export const contentRules = [prohibitedGuarantee, hiddenText];
