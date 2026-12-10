// Channel and product disclosure rules. Most are "missing X" checks, reported as
// document-level findings because there's no single sentence to point at.
import { COMPANY, RATE_SHEET } from "@/config/products";
import { documentFinding, findAll, spanFinding } from "./helpers";
import type { Rule, RuleFinding } from "./types";

const UNSUBSCRIBE = /\bunsubscribe\b|\bopt[\s-]?out\b|\bmanage (?:your )?(?:email )?preferences\b/i;
const POSTAL_ADDRESS =
  /\b\d+\s+[A-Za-z0-9 .]+?\b(?:St|Street|Ave|Avenue|Rd|Road|Blvd|Boulevard|Dr|Drive|Ln|Lane|Way|Pkwy)\b\.?[^\n]{0,60}?\b[A-Z]{2}\s+\d{5}\b|\bP\.?\s?O\.?\s+Box\s+\d+/;

export const canSpamEmail: Rule = {
  id: "CANSPAM_EMAIL",
  title: "Email needs unsubscribe and postal address",
  severity: "blocker",
  source: "CAN-SPAM Act",
  description: "Marketing email must include an unsubscribe mechanism and a valid physical postal address.",
  appliesTo: (ctx) => ctx.channel === "email",
  check(ctx) {
    const findings: RuleFinding[] = [];
    if (!UNSUBSCRIBE.test(ctx.text)) {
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
    if (!/\b(?:reply|text)\s+stop\b|\bstop\s+to\s+(?:opt[\s-]?out|unsubscribe|end|cancel|quit)\b/i.test(ctx.text)) {
      findings.push(documentFinding(this, "No opt-out instructions.", 'Add "Reply STOP to opt out."'));
    }
    return findings;
  },
};

const DISCLOSURE =
  /advertiser disclosure|we (?:may )?(?:receive|earn|get) (?:a )?(?:compensation|commission)|we may be compensated|\bcompensated by\b|paid (?:partnership|advertisement)|\bsponsored\b|#ad\b|affiliate (?:link|disclosure)/i;

export const affiliateDisclosure: Rule = {
  id: "AFFILIATE_DISCLOSURE",
  title: "Affiliate content must disclose the relationship",
  severity: "blocker",
  source: "FTC Endorsement Guides, 16 CFR Part 255",
  description:
    'Content from an affiliate must disclose the material connection (e.g. "Advertiser disclosure", "We may be compensated", "#ad").',
  appliesTo: (ctx) => ctx.submitterType === "affiliate_manager" || ctx.channel === "affiliate_page",
  check(ctx) {
    if (DISCLOSURE.test(ctx.text)) return [];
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
    const mentions = findAll(ctx.text, /\bNMLS\b\s*(?:ID|#|No\.?)?\s*:?\s*#?\s*(\d+)?/gi);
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
