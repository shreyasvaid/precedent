// Channel and product disclosure rules. Most are "missing X" checks, reported as
// document-level findings because there's no single sentence to point at.
import { COMPANY, RATE_SHEET } from "@/config/products";
import { documentFinding, findAll, isNegated, spanFinding } from "./helpers";
import type { Rule, RuleFinding } from "./types";

// True if the pattern appears at least once without a negation right before it
// ("You cannot opt out", "This post is not sponsored" don't count).
function presentAndNotNegated(text: string, pattern: RegExp): boolean {
  return findAll(text, pattern).some((hit) => !isNegated(text, hit.start) && !/\b(?:never|not)\s+$/i.test(text.slice(Math.max(0, hit.start - 8), hit.start)));
}

const UNSUBSCRIBE = /\bunsubscribe\b|\bopt[\s-]?out\b|\bmanage (?:your )?(?:email )?preferences\b|\bstop receiving\b/gi;
// A US street address ending in a state (code or full name) and ZIP, or a PO box.
// The address may span lines, as email footers usually do.
const POSTAL_ADDRESS =
  /\b\d+\s+[A-Za-z0-9 .]+?\b(?:St|Street|Ave|Avenue|Rd|Road|Blvd|Boulevard|Dr|Drive|Ln|Lane|Way|Pkwy)\b\.?[\s\S]{0,80}?\b(?:[A-Z]{2}|[A-Z][a-z]+(?:\s[A-Z][a-z]+)?)\s+\d{5}(?:-\d{4})?\b|\bP\.?\s?O\.?\s+Box\s+\d+/;

export const canSpamEmail: Rule = {
  id: "CANSPAM_EMAIL",
  title: "Email needs unsubscribe and postal address",
  severity: "blocker",
  source: "CAN-SPAM Act",
  description: "Marketing email must include an unsubscribe mechanism and a valid physical postal address.",
  appliesTo: (ctx) => ctx.channel === "email",
  check(ctx) {
    const findings: RuleFinding[] = [];
    if (!presentAndNotNegated(ctx.text, UNSUBSCRIBE)) {
      findings.push(documentFinding(this, "No unsubscribe mechanism found.", 'Add an unsubscribe link, e.g. "Unsubscribe from these emails."'));
    }
    if (!POSTAL_ADDRESS.test(ctx.text)) {
      findings.push(documentFinding(this, "No physical postal address found.", `Add the company address: ${COMPANY.legalName}, ${COMPANY.postalAddress}.`));
    }
    return findings;
  },
};

export const smsOptOut: Rule = {
  id: "SMS_OPT_OUT",
  title: "SMS needs brand and opt-out",
  severity: "blocker",
  source: "TCPA / CTIA guidelines",
  description: 'A marketing text must identify the brand and say how to opt out (e.g. "Reply STOP").',
  appliesTo: (ctx) => ctx.channel === "sms",
  check(ctx) {
    const findings: RuleFinding[] = [];
    if (!new RegExp(COMPANY.shortName, "i").test(ctx.text)) {
      findings.push(documentFinding(this, "The message doesn't identify ClearPath.", 'Start with the brand, e.g. "ClearPath: ..."'));
    }
    if (!/\b(?:reply|text|txt)\s+stop\b|\bstop\s+to\s+(?:opt[\s-]?out|unsubscribe|end|cancel|quit)\b/i.test(ctx.text)) {
      findings.push(documentFinding(this, "No opt-out instructions.", 'Add "Reply STOP to opt out."'));
    }
    return findings;
  },
};

const DISCLOSURE = new RegExp(
  [
    String.raw`advertiser disclosure`,
    String.raw`we (?:may )?(?:receive|earn|get|make) (?:a )?(?:compensation|commission|fee|money)`,
    String.raw`we(?:'re|’re| are)? (?:may be )?(?:compensated|paid)\b`,
    String.raw`\bcompensates? us\b`,
    String.raw`\bcompensated by\b`,
    String.raw`paid (?:partnership|advertisement|promotion)`,
    String.raw`\bsponsored\b`,
    String.raw`#ad\b`,
    String.raw`^\s*ad\b`,
    String.raw`affiliate (?:link|disclosure)`,
  ].join("|"),
  "gim",
);

export const affiliateDisclosure: Rule = {
  id: "AFFILIATE_DISCLOSURE",
  title: "Affiliate content must disclose the relationship",
  severity: "blocker",
  source: "FTC Endorsement Guides, 16 CFR Part 255",
  description:
    'Content from an affiliate must disclose the material connection (e.g. "Advertiser disclosure", "We may be compensated", "#ad").',
  appliesTo: (ctx) => ctx.submitterType === "affiliate_manager" || ctx.channel === "affiliate_page",
  check(ctx) {
    if (presentAndNotNegated(ctx.text, DISCLOSURE)) return [];
    return [
      documentFinding(
        this,
        "No disclosure that the publisher is compensated by ClearPath.",
        'Add a clear disclosure near the top, e.g. "Advertiser disclosure: We may be compensated when you apply through our links."',
      ),
    ];
  },
};

export const mortgageNmls: Rule = {
  id: "MORTGAGE_NMLS",
  title: "Mortgage ads need company name and NMLS ID",
  severity: "blocker",
  source: "SAFE Act / state law (modeled as company policy)",
  description: "Mortgage advertising must include the company name and its NMLS ID.",
  appliesTo: (ctx) => ctx.product === "mortgage_prequal",
  check(ctx) {
    const findings: RuleFinding[] = [];
    const nmlsId = RATE_SHEET.mortgage_prequal.nmlsId;
    if (!/clearpath financial/i.test(ctx.text)) {
      findings.push(documentFinding(this, "Company name not stated.", `Include "${COMPANY.legalName}".`));
    }
    const mentions = findAll(ctx.text, /\bNMLS\b\s*(?:Unique\s+Identifier|ID|#|No\.?)?\s*:?\s*#?\s*(\d+)?/gi);
    if (mentions.length === 0) {
      findings.push(documentFinding(this, "NMLS ID not stated.", `Add "NMLS #${nmlsId}".`));
    }
    for (const m of mentions) {
      if (m.groups[0] && m.groups[0] !== nmlsId) {
        findings.push(spanFinding(this, ctx, m, `NMLS ID ${m.groups[0]} doesn't match ClearPath's (${nmlsId}).`, `Use "NMLS #${nmlsId}".`));
      }
    }
    if (mentions.length > 0 && mentions.every((m) => !m.groups[0])) {
      findings.push(documentFinding(this, "NMLS is mentioned but the ID number is missing.", `Add "NMLS #${nmlsId}".`));
    }
    return findings;
  },
};

export const channelRules = [canSpamEmail, smsOptOut, affiliateDisclosure, mortgageNmls];
