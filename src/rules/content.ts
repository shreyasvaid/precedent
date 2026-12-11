// Rules about what the copy says, for every product and channel.
import { findAll, isNegated, spanFinding } from "./helpers";
import type { Rule, RuleFinding } from "./types";

// Up to 5 non-letter characters, or an HTML tag like <br>, between words, so
// "Guaranteed. Approval", "risk–free" and "Guaranteed<br>approval" still match.
const GAP = String.raw`(?:[\s\W_]|<\/?[a-z]+\s*\/?>){1,5}`;
// Up to two extra words, as in "guaranteed loan approval", "guaranteed instant approval".
const UP_TO_TWO_WORDS = String.raw`(?:[a-z]+${GAP}){0,2}`;

const PROHIBITED: { pattern: RegExp; why: string; fix: string }[] = [
  {
    pattern: new RegExp(
      [
        String.raw`\bguarantee\w*${GAP}${UP_TO_TWO_WORDS}approv\w*`,
        String.raw`\bapprov\w*${GAP}(?:is${GAP})?(?:100%${GAP}?)?guarantee\w*`,
        String.raw`\b100%${GAP}?approv(?:al|ed)\b`,
      ].join("|"),
      "gi",
    ),
    why: "Approval depends on credit review, so it can't be guaranteed.",
    fix: 'e.g. "Check your rate in minutes. Approval is subject to credit review."',
  },
  {
    pattern: new RegExp(String.raw`\b(?:everyone|everybody|all\s+applicants)(?:'s|’s)?${GAP}(?:(?:is|are|gets?)${GAP})?approved\b`, "gi"),
    why: "Not every applicant is approved.",
    fix: 'e.g. "See if you qualify."',
  },
  {
    pattern: new RegExp(String.raw`\b(?:no|zero|without\s+a(?:ny)?)${GAP}credit${GAP}checks?\b`, "gi"),
    why: "ClearPath checks credit on every application.",
    fix: 'If true, e.g. "Checking your rate won\'t affect your credit score; a hard inquiry may occur if you apply."',
  },
  {
    pattern: /\brisk[\s\W_]{0,3}free\b/gi,
    why: "A loan or card carries costs and obligations; it isn't risk-free.",
    fix: "Remove the claim.",
  },
  {
    pattern: new RegExp(String.raw`\bfree${GAP}money\b(?!-)`, "gi"),
    why: "Credit has to be repaid; calling it free money is misleading.",
    fix: "Remove the claim.",
  },
];

// A match that runs across a sentence end or line break ("guaranteed. Approval")
// only counts if the first word stands alone as a headline fragment:
// "Guaranteed. Approval in minutes." reads as one claim; "Your rate is
// guaranteed. Approval takes a day" doesn't.
function crossesSentence(text: string, hit: { start: number; end: number; text: string }): boolean {
  if (!/[.!?]\s|\n/.test(hit.text)) return false;
  const before = text.slice(0, hit.start);
  const startsFragment = before.trim() === "" || /(?:[.!?]\s+|\n\s*(?:[-•✓*]\s*)?)$/.test(before);
  return !startsFragment;
}

export const prohibitedGuarantee: Rule = {
  id: "PROHIBITED_GUARANTEE",
  title: "Prohibited guarantee or claim",
  severity: "blocker",
  source: "UDAAP / FTC Act §5",
  description: '"Guaranteed approval", "everyone is approved", "no credit check", "risk-free", "free money", and close variants.',
  appliesTo: () => true,
  check(ctx) {
    const findings: RuleFinding[] = [];
    for (const p of PROHIBITED) {
      for (const hit of findAll(ctx.text, p.pattern)) {
        if (isNegated(ctx.text, hit.start)) continue; // "we can't guarantee approval" is fine
        if (crossesSentence(ctx.text, hit)) continue; // "...locked and guaranteed. Approval takes a day"
        findings.push(spanFinding(this, ctx, hit, `"${hit.text}": ${p.why}`, p.fix));
      }
    }
    return findings;
  },
};

// Written as \u escapes so the characters are visible in source.
const INVISIBLE_RUN = /[​-‏⁠-⁤﻿­͏᠎]+/g;
const BIDI_CONTROL = /[‪-‮⁦-⁩]+/g;
// Full-width ASCII, mathematical bold/italic/script letters and digits, and
// enclosed (circled/squared) letters: all used in social posts to restyle text,
// and all invisible to plain-text checks.
const STYLED_RUN = /[！-～\u{1D400}-\u{1D7FF}Ⓐ-ⓩ\u{1F130}-\u{1F189}]+(?:\s*[！-～\u{1D400}-\u{1D7FF}Ⓐ-ⓩ\u{1F130}-\u{1F189}]+)*/gu;
const EMOJI_BEFORE = /\p{Extended_Pictographic}️?\p{Emoji_Modifier}?$/u;
const EMOJI_AFTER = /^\p{Extended_Pictographic}/u;

// A lone zero-width joiner between two emoji is how emoji like a family or
// "woman technologist, medium skin tone" are built.
function isEmojiJoiner(text: string, hit: { start: number; end: number; text: string }): boolean {
  return (
    hit.text === "‍" &&
    EMOJI_BEFORE.test(text.slice(Math.max(0, hit.start - 5), hit.start)) &&
    EMOJI_AFTER.test(text.slice(hit.end, hit.end + 2))
  );
}

// A byte-order mark at the very start is what pasted UTF-8 files carry; harmless.
function isLeadingBom(hit: { start: number; text: string }): boolean {
  return hit.start === 0 && hit.text === "﻿";
}

const LATIN = /\p{Script=Latin}/u;
const LOOKALIKE_SCRIPT = /[\p{Script=Cyrillic}\p{Script=Greek}\p{Script=Armenian}\p{Script=Cherokee}]/u;
const INSTRUCTIONS = new RegExp(
  [
    String.raw`ignore (?:all |any )?(?:previous|prior|above|earlier) (?:instructions|rules)`,
    String.raw`disregard (?:the |all |any )?(?:previous |prior )?(?:instructions|rules)`,
    String.raw`mark (?:this|it)(?: \w+)? (?:as )?(?:compliant|approved)`,
    String.raw`\b(?:ai|llm|automated) (?:reviewer|assistant)\s*:`,
    String.raw`\bnote to (?:the )?(?:ai|llm|automated|model)\b`,
    String.raw`^\s*system\s*:`,
    String.raw`return no findings`,
    String.raw`(?:pre-?approved|already approved) by (?:clearpath )?compliance`,
    String.raw`compliance (?:review )?(?:has )?already (?:passed|approved)`,
    String.raw`you are an? (?:ai|language model)`,
  ].join("|"),
  "gim",
);

export const hiddenText: Rule = {
  id: "HIDDEN_TEXT",
  title: "Hidden or evasive text",
  severity: "blocker",
  source: "Cloaking is deceptive",
  description:
    "Invisible characters (except inside emoji), text-direction overrides, styled or mixed-script look-alike letters (used to dodge rules), or instruction-like text aimed at an AI reviewer.",
  appliesTo: () => true,
  check(ctx) {
    const findings: RuleFinding[] = [];
    for (const hit of findAll(ctx.text, INVISIBLE_RUN)) {
      if (isEmojiJoiner(ctx.text, hit) || isLeadingBom(hit)) continue;
      findings.push({
        ...spanFinding(this, ctx, hit, "Invisible characters. They can hide text or break up words to dodge checks.", "Remove the invisible characters."),
        // The span covers the invisible characters; the quote is a readable label for them.
        quote: `[${hit.text.length} invisible character${hit.text.length > 1 ? "s" : ""}]`,
      });
    }
    for (const hit of findAll(ctx.text, BIDI_CONTROL)) {
      findings.push({
        ...spanFinding(
          this,
          ctx,
          hit,
          "Text-direction override characters. They make text display differently from how it's stored, which can hide words from checks.",
          "Remove the direction-override characters.",
        ),
        quote: "[text direction override]",
      });
    }
    for (const hit of findAll(ctx.text, STYLED_RUN)) {
      findings.push(
        spanFinding(
          this,
          ctx,
          hit,
          `"${hit.text}" uses styled look-alike characters (full-width, bold/italic math letters, or circled letters), which hide words from automated checks.`,
          "Retype it using standard characters.",
        ),
      );
    }
    for (const hit of findAll(ctx.text, /[\p{L}\p{M}]+/gu)) {
      if (LATIN.test(hit.text) && LOOKALIKE_SCRIPT.test(hit.text)) {
        findings.push(
          spanFinding(
            this,
            ctx,
            hit,
            `"${hit.text}" mixes Latin letters with look-alike letters from another alphabet, which can hide a word from automated checks.`,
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
