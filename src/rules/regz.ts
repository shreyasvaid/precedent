// Truth in Lending (Reg Z) advertising rules, simplified for the demo.
import { RATE_SHEET } from "@/config/products";
import { findAll, nearby, NOT_A_RATE_AFTER, spanFinding, statedAprs } from "./helpers";
import type { Rule, RuleFinding } from "./types";

const MONEY = String.raw`\$\s?\d[\d,]*(?:\.\d{2})?`;
const PER_MONTH = String.raw`(?:\/\s*(?:mo(?:nth)?|mth)\b\.?|per\s+(?:mo(?:nth)?|mth)\b\.?|(?:a|every|each)\s+month|monthly\b)`;
const TIME_UNIT = String.raw`(?:months?|mos?\b\.?|years?|yrs?\b\.?)`;
// "36 easy payments", "24 fixed monthly payments"; not "$40,000 with payments".
const PAYMENT_ADJECTIVE = String.raw`(?:easy|low|small|fixed|equal|simple|affordable|flexible|convenient)`;
const SPAN_OF_TIME = String.raw`\d+(?:\s*(?:-|–|to)\s*\d+)?\s*${TIME_UNIT}`;

// Trigger terms for closed-end credit (personal loans, mortgages).
const TRIGGERS: { label: string; pattern: RegExp }[] = [
  {
    label: "a payment amount",
    pattern: new RegExp(
      [
        String.raw`(?:payments?\s+(?:as\s+low\s+as|of|from|starting\s+at)\s+)?${MONEY}\s*${PER_MONTH}`,
        String.raw`(?:monthly\s+)?payments?\s+(?:as\s+low\s+as|of|from|starting\s+at)\s+${MONEY}`,
        String.raw`\b\d[\d,]*\s+dollars\s+${PER_MONTH}`,
      ].join("|"),
      "gi",
    ),
  },
  {
    label: "the number of payments or repayment period",
    pattern: new RegExp(
      [
        String.raw`(?<![\d,.$])\b\d+\s+(?:${PAYMENT_ADJECTIVE}\s+)?(?:monthly\s+)?payments\b`,
        String.raw`\b(?:repay|pay\s+(?:it\s+)?back|terms?)\s+(?:over|in|of|from|up\s+to)\s+${SPAN_OF_TIME}`,
        String.raw`\b\d+[-\s]?(?:month|mo|year|yr)\s+(?:[a-z]+\s+){0,2}?(?:term|loan)s?\b`,
      ].join("|"),
      "gi",
    ),
  },
  {
    label: "a down payment",
    pattern: /(?:\b\d+(?:\.\d+)?\s?%|\$\s?\d[\d,]*)\s+down\b|\b(?:zero|no)\s+(?:money\s+)?down\b|\bdown\s+payments?\s+(?:of|as\s+low\s+as)\b/gi,
  },
  {
    label: "a finance charge amount",
    pattern: new RegExp(
      String.raw`${MONEY}\s+(?:in\s+)?(?:total\s+)?(?:interest|finance\s+charges?)\b|\b(?:total\s+)?(?:interest|finance\s+charges?)\s+(?:of|just|only|is|:)?\s*${MONEY}`,
      "gi",
    ),
  },
];

// Dollar amounts that aren't this loan's payment or cost: savings ("save $300 a
// month"), income ("income of $2,000 a month"), or the reader's current bills
// ("paying $2,000 a month in rent", "$400 a month in credit card interest").
function isNotThisLoansTerms(text: string, hit: { start: number; end: number }): boolean {
  const before = text.slice(Math.max(0, hit.start - 30), hit.start);
  const after = text.slice(hit.end, hit.end + 40);
  if (/\b(?:save[sd]?|saving|savings\s+of|cut|earn(?:s|ed)?|income\s+of|average\s+of|lower\s+(?:your\s+)?payments?\s+by)\s+(?:up\s+to\s+|over\s+|about\s+|an\s+average\s+of\s+)?$/i.test(before)) {
    return true;
  }
  return /^\s*(?:in|on|for)\s+(?:rent|income|(?:credit\s+card\s+|high[-\s]interest\s+)?(?:interest|debt))\b/i.test(after);
}

// Repayment terms stated as terms, not just any "N months" ("12 months of free
// credit monitoring" doesn't count).
const REPAYMENT_TERMS = new RegExp(
  [
    String.raw`\b(?:for|over|in|within)\s+${SPAN_OF_TIME}`,
    String.raw`\b\d+[-\s]?(?:month|mo|year|yr)\s+(?:[a-z]+\s+){0,2}?(?:term|loan)s?\b`,
    String.raw`\bterms?\s+(?:of|from)\s+\d+`,
    String.raw`(?<![\d,.$])\b\d+\s+(?:${PAYMENT_ADJECTIVE}\s+)?(?:monthly\s+)?payments\b`,
  ].join("|"),
  "i",
);

export const regzClosedTrigger: Rule = {
  id: "REGZ_CLOSED_TRIGGER",
  title: "Trigger terms need full disclosure",
  severity: "blocker",
  source: "Reg Z §1026.24(d)",
  description:
    "If a closed-end credit ad states a payment amount, number of payments or repayment period, down payment, or finance charge amount, it must also state the APR and the repayment terms.",
  appliesTo: (ctx) => ctx.product === "personal_loan" || ctx.product === "mortgage_prequal",
  check(ctx) {
    const hits = TRIGGERS.flatMap((t) => findAll(ctx.text, t.pattern).map((h) => ({ ...h, label: t.label })))
      .filter((h) => !isNotThisLoansTerms(ctx.text, h))
      .sort((a, b) => a.start - b.start);
    if (hits.length === 0) return [];
    const missing: string[] = [];
    // An actual stated APR, not just the word ("No hidden APR games" doesn't count).
    if (statedAprs(ctx.text).length === 0) missing.push("the APR");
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

// A rate word right before the number ("rates as low as 9.99%", "interest of 5%")
// or right after it ("9.99% interest", "5% fixed rate"). Anything farther away,
// like "95% of customers rate us 5 stars", isn't a statement of a rate.
const RATE_WORD_BEFORE = /\b(?:rates?|interest(?:\s+rates?)?)\b(?:\s+(?:of|from|as\s+low\s+as|at|starting\s+at|is|are|just|only|currently))*\s*:?\s*$/i;
const RATE_WORD_AFTER = /^\s*(?:\(?\s*(?:fixed|variable)\s+)?(?:interest|rate)\b/i;
const APR_RIGHT_AFTER = /^[ \t *†‡¹²³]*\n?[ \t]*(?:intro(?:ductory)?\s+|variable\s+|fixed\s+|purchase\s+)?(?:APR|A\.P\.R\.|annual percentage rate)/i;

export const regzRateAsApr: Rule = {
  id: "REGZ_RATE_AS_APR",
  title: "Rates must be stated as an APR",
  severity: "major",
  source: "Reg Z §1026.24(c), §1026.16(b)",
  description: 'A rate or interest percentage must be stated as an "APR" or "annual percentage rate".',
  appliesTo: () => true,
  check(ctx) {
    const findings: RuleFinding[] = [];
    for (const hit of findAll(ctx.text, /(?<![\d.])\d{1,2}(?:\.\d{1,2})?\s?(?:%|percent\b)/gi)) {
      const after = ctx.text.slice(hit.end, hit.end + 40);
      if (NOT_A_RATE_AFTER.test(after)) continue; // "2% cash back", "3% of each transfer", "20% off"
      if (APR_RIGHT_AFTER.test(after)) continue; // "8.99% APR", "8.99%\nAPR", "8.99%* APR"
      const before = ctx.text.slice(Math.max(0, hit.start - 40), hit.start);
      const statesARate = RATE_WORD_BEFORE.test(before) || RATE_WORD_AFTER.test(after);
      if (!statesARate) continue;
      if (/\bAPRs?\b|annual percentage rate/i.test(nearby(ctx.text, hit.start, hit.end, 25))) continue;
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
    return findings;
  },
};

const DURATION = /\b\d+\s*(?:months?|mos?\b\.?|billing\s+cycles?)|\b(?:first|one|1)\s+(?:full\s+)?year\b/i;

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
    // A promo stated as "0% interest" instead of an APR is still a promotional rate.
    const interestPromos = findAll(ctx.text, /(?<![\d.])0(?:\.0+)?\s?%\s*(?:intro(?:ductory)?\s+)?interest\b/gi).map((h) => ({
      value: 0,
      start: h.start,
      end: h.start + h.text.indexOf("%") + 1,
    }));
    const promos = [...aprs.filter((a) => a.value < card.purchaseAprMin), ...interestPromos.filter((p) => !aprs.some((a) => a.start === p.start))];
    if (promos.length === 0) return [];
    const hasGoToApr = aprs.some((a) => a.value >= card.purchaseAprMin);
    return promos.flatMap((promo) => {
      // Label and duration have to be in the promo's own sentence.
      const sentence = nearby(ctx.text, promo.start, promo.end, 160);
      const missing: string[] = [];
      if (!/\bintro(?:ductory)?\b/i.test(sentence)) missing.push('an "intro" or "introductory" label next to the rate');
      if (!DURATION.test(sentence)) missing.push("how long the intro rate lasts");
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
  description: "Any APR stated (and a card's intro period) must match the current rate sheet. Catches stale or mistyped offers.",
  appliesTo: (ctx) => ctx.product === "personal_loan" || ctx.product === "credit_card",
  check(ctx) {
    const findings: RuleFinding[] = [];
    for (const apr of statedAprs(ctx.text)) {
      // "0.25% APR autopay discount" is a small rate reduction, not a stated rate.
      if (apr.value <= 1 && /^\s*(?:APR\s+)?(?:autopay\s+|loyalty\s+)?(?:discount|reduction)/i.test(ctx.text.slice(apr.end, apr.end + 30))) {
        continue;
      }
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
      // A card's intro offer also has a length on the rate sheet.
      if (ctx.product === "credit_card" && apr.value === RATE_SHEET.credit_card.intro.apr) {
        const intro = RATE_SHEET.credit_card.intro;
        const sentence = nearby(ctx.text, apr.start, apr.end, 160);
        const stated = sentence.match(/\b(\d+)\s*(?:months?|mos?\b\.?|billing\s+cycles?)/i);
        if (stated && Number(stated[1]) !== intro.months) {
          findings.push(
            spanFinding(
              this,
              ctx,
              apr,
              `The intro period of ${stated[1]} months isn't on the current rate sheet (${intro.apr}% intro APR for ${intro.months} months).`,
              `Use the rate sheet's intro period: ${intro.months} months.`,
            ),
          );
        }
      }
    }
    return findings;
  },
};

export const regzRules = [regzClosedTrigger, regzRateAsApr, regzIntroRate, rateSheetMismatch];
