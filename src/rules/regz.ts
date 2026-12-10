// Truth in Lending (Reg Z) advertising rules, simplified for the demo.
import { RATE_SHEET } from "@/config/products";
import { APR_WORDS, findAll, nearby, spanFinding, statedAprs } from "./helpers";
import type { Rule, RuleFinding } from "./types";

// Trigger terms for closed-end credit (personal loans, mortgages).
const TRIGGERS: { label: string; pattern: RegExp }[] = [
  {
    label: "a payment amount",
    pattern:
      /(?:payments?\s+(?:as\s+low\s+as|of|from|starting\s+at)\s+)?\$\s?\d[\d,]*(?:\.\d{2})?\s*(?:\/\s*mo(?:nth)?\b|per\s+month|a\s+month|monthly\b|\/\s*month)|(?:monthly\s+)?payments?\s+(?:as\s+low\s+as|of|from|starting\s+at)\s+\$\s?\d[\d,]*(?:\.\d{2})?/gi,
  },
  {
    label: "the number of payments or repayment period",
    pattern:
      /\b\d+\s+(?:monthly\s+)?payments\b|\b(?:repay|pay\s+(?:it\s+)?back|terms?)\s+(?:over|in|of|up\s+to)\s+\d+\s*(?:months|years)\b|\b\d+[-\s](?:month|year)\s+(?:term|loan)s?\b/gi,
  },
  { label: "a down payment", pattern: /\b(?:\d+(?:\.\d+)?\s?%|\$\s?\d[\d,]*)\s+down\b|\bdown\s+payments?\s+(?:of|as\s+low\s+as)\b/gi },
  { label: "a finance charge amount", pattern: /\$\s?\d[\d,]*(?:\.\d{2})?\s+(?:in\s+)?(?:total\s+)?(?:interest|finance\s+charges?)\b/gi },
];

const REPAYMENT_TERMS = /\b\d+\s*(?:to|-|–)?\s*\d*\s*(?:months|month|years|year)\b|\b\d+\s+(?:monthly\s+)?payments\b/i;

export const regzClosedTrigger: Rule = {
  id: "REGZ_CLOSED_TRIGGER",
  title: "Trigger terms need full disclosure",
  severity: "blocker",
  source: "Reg Z §1026.24(d)",
  description:
    "If a closed-end credit ad states a payment amount, number of payments or repayment period, down payment, or finance charge amount, it must also state the APR and the repayment terms.",
  appliesTo: (ctx) => ctx.product === "personal_loan" || ctx.product === "mortgage_prequal",
  check(ctx) {
    const hits = TRIGGERS.flatMap((t) => findAll(ctx.text, t.pattern).map((h) => ({ ...h, label: t.label }))).sort(
      (a, b) => a.start - b.start,
    );
    if (hits.length === 0) return [];
    const missing: string[] = [];
    if (!APR_WORDS.test(ctx.text)) missing.push("the APR");
    if (!REPAYMENT_TERMS.test(ctx.text)) missing.push("the repayment terms");
    if (missing.length === 0) return [];
    const first = hits[0];
    return [
      spanFinding(
        this,
        ctx,
        first,
        `States ${first.label} ("${first.text.trim()}"), which requires also stating ${missing.join(" and ")}.`,
        `Add ${missing.join(" and ")} near this claim, e.g. "Payment example: $X/mo for 36 months at Y% APR."`,
      ),
    ];
  },
};

export const regzRateAsApr: Rule = {
  id: "REGZ_RATE_AS_APR",
  title: "Rates must be stated as an APR",
  severity: "major",
  source: "Reg Z §1026.24(c), §1026.16(b)",
  description: 'A rate or interest percentage must be stated as an "APR" or "annual percentage rate".',
  appliesTo: () => true,
  check(ctx) {
    const findings: RuleFinding[] = [];
    for (const hit of findAll(ctx.text, /(?<![\d.])\d{1,2}(?:\.\d{1,2})?\s?%/g)) {
      const around = nearby(ctx.text, hit.start, hit.end, 35);
      const talksAboutRate = /\b(?:rates?|interest)\b/i.test(around);
      if (talksAboutRate && !APR_WORDS.test(around)) {
        findings.push(
          spanFinding(
            this,
            ctx,
            hit,
            `"${hit.text}" reads as an interest rate but isn't labeled as an APR.`,
            `State it as an APR, e.g. "${hit.text} APR".`,
          ),
        );
      }
    }
    return findings;
  },
};

export const regzIntroRate: Rule = {
  id: "REGZ_INTRO_RATE",
  title: "Promotional rates need intro label, duration and go-to APR",
  severity: "blocker",
  source: "Reg Z §1026.16(g)",
  description:
    'A promotional rate must be labeled "intro" or "introductory" next to the rate, and the ad must state how long it lasts and the APR that applies afterward.',
  appliesTo: (ctx) => ctx.product === "credit_card",
  check(ctx) {
    const card = RATE_SHEET.credit_card;
    const aprs = statedAprs(ctx.text);
    const promos = aprs.filter((a) => a.value < card.purchaseAprMin);
    if (promos.length === 0) return [];
    const hasGoToApr = aprs.some((a) => a.value >= card.purchaseAprMin);
    const hasDuration = /\b\d+\s*(?:months?|billing\s+cycles?)\b/i.test(ctx.text);
    return promos.flatMap((promo) => {
      const missing: string[] = [];
      if (!/\bintro(?:ductory)?\b/i.test(nearby(ctx.text, promo.start, promo.end, 30))) {
        missing.push('an "intro" or "introductory" label next to the rate');
      }
      if (!hasDuration) missing.push("how long the intro rate lasts");
      if (!hasGoToApr) missing.push("the APR that applies after the intro period");
      if (missing.length === 0) return [];
      return [
        spanFinding(
          this,
          ctx,
          promo,
          `Promotional ${promo.value}% APR is missing ${missing.join("; ")}.`,
          `e.g. "${card.intro.apr}% intro APR on ${card.intro.appliesTo} for ${card.intro.months} months, then a variable APR of ${card.purchaseAprMin}%–${card.purchaseAprMax}%."`,
        ),
      ];
    });
  },
};

export const rateSheetMismatch: Rule = {
  id: "RATE_SHEET_MISMATCH",
  title: "APR outside the current rate sheet",
  severity: "blocker",
  source: "Company policy",
  description: "Any APR stated must fall within the current rate sheet. Catches stale or mistyped offers.",
  appliesTo: (ctx) => ctx.product === "personal_loan" || ctx.product === "credit_card",
  check(ctx) {
    const findings: RuleFinding[] = [];
    for (const apr of statedAprs(ctx.text)) {
      let allowed: string;
      let ok: boolean;
      if (ctx.product === "personal_loan") {
        const pl = RATE_SHEET.personal_loan;
        ok = apr.value >= pl.aprMin && apr.value <= pl.aprMax;
        allowed = `${pl.aprMin}%–${pl.aprMax}% APR`;
      } else {
        const cc = RATE_SHEET.credit_card;
        ok = apr.value === cc.intro.apr || (apr.value >= cc.purchaseAprMin && apr.value <= cc.purchaseAprMax);
        allowed = `${cc.intro.apr}% intro APR, or ${cc.purchaseAprMin}%–${cc.purchaseAprMax}% APR`;
      }
      if (!ok) {
        findings.push(
          spanFinding(
            this,
            ctx,
            apr,
            `${apr.value}% APR isn't on the current rate sheet (${allowed}).`,
            `Use a rate from the current rate sheet: ${allowed}.`,
          ),
        );
      }
    }
    return findings;
  },
};

export const regzRules = [regzClosedTrigger, regzRateAsApr, regzIntroRate, rateSheetMismatch];
