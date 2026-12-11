import type { Rule, RuleContext, RuleFinding } from "./types";

export type Hit = {
  start: number;
  end: number;
  text: string;
  groups: (string | undefined)[];
  // [start, end) of each capture group, from the regex `d` flag.
  groupSpans: ([number, number] | undefined)[];
};

// Every match of a pattern, with offsets into the original text.
export function findAll(text: string, pattern: RegExp): Hit[] {
  let flags = pattern.flags;
  if (!flags.includes("g")) flags += "g";
  if (!flags.includes("d")) flags += "d";
  const re = new RegExp(pattern.source, flags);
  return [...text.matchAll(re)].map((m) => ({
    start: m.index,
    end: m.index + m[0].length,
    text: m[0],
    groups: m.slice(1),
    groupSpans: (m.indices ?? []).slice(1) as ([number, number] | undefined)[],
  }));
}

export function spanFinding(
  rule: Pick<Rule, "id" | "severity">,
  ctx: RuleContext,
  hit: { start: number; end: number },
  explanation: string,
  suggestedFix: string,
): RuleFinding {
  return {
    ruleId: rule.id,
    severity: rule.severity,
    start: hit.start,
    end: hit.end,
    quote: ctx.text.slice(hit.start, hit.end),
    explanation,
    suggestedFix,
  };
}

export function documentFinding(
  rule: Pick<Rule, "id" | "severity">,
  explanation: string,
  suggestedFix: string,
): RuleFinding {
  return { ruleId: rule.id, severity: rule.severity, start: null, end: null, quote: null, explanation, suggestedFix };
}

// Sentence ends: . ! or ? followed by whitespace, or a line break.
const SENTENCE_END = /[.!?](?=\s)|\n/g;

export function sentenceBounds(text: string, start: number, end: number): [number, number] {
  let from = 0;
  let to = text.length;
  for (const m of text.matchAll(SENTENCE_END)) {
    const stop = m.index + 1;
    if (stop <= start) from = stop;
    else if (m.index >= end) {
      to = m.index;
      break;
    }
  }
  return [from, to];
}

// Text within `radius` characters of a span, clipped to the surrounding sentence
// so a disclosure in a different sentence doesn't count as "next to" the claim.
export function nearby(text: string, start: number, end: number, radius: number): string {
  const [from, to] = sentenceBounds(text, start, end);
  return text.slice(Math.max(from, start - radius), Math.min(to, end + radius));
}

export const APR_WORDS = /\bAPRs?\b|\bA\.P\.R\.|annual percentage rate/i;

// Percentages that describe something other than an interest rate:
// "2% cash back", "3% of each transfer", "(47%) of cardholders", "20% off", "1%–8% origination fee".
export const NOT_A_RATE_AFTER =
  /^\s*\)?\s*(?:cash\s*back|back\b|off\b|of\b|fees?\b|origination|balance\s+transfer|discount|savings?\b|more\b|less\b|down\b|stars?\b|rating\b)/i;

// A number written as a percentage: "8.99%", "8.99 %", "8.99 percent".
const PERCENT = String.raw`\s?(?:%|percent\b)`;
const RATE = String.raw`(?<![\d.])(\d{1,3}(?:\.\d{1,2})?)${PERCENT}`;
// Footnote marks, non-breaking spaces and HTML entities that can sit between a rate and "APR".
const FILLER = String.raw`(?:[ \t \d.%()\-–*†‡¹²³]|&nbsp;|\bto\b|\n|intro(?:ductory)?|promotional|variable|fixed|purchase)`;

export type StatedApr = { value: number; start: number; end: number };

// A stated APR value, e.g. "8.99% APR", "8.99%-35.99% APR", "APR of 21.24%",
// "0% intro APR", "5.99%* APR", "APRs 5.99-35.99%". Spans cover the number and its % sign.
export function statedAprs(text: string): StatedApr[] {
  const results = new Map<number, StatedApr>();
  const add = (value: string | undefined, span: [number, number] | undefined) => {
    if (value === undefined || !span) return;
    if (NOT_A_RATE_AFTER.test(text.slice(span[1]).replace(/^\s?(?:%|percent\b)/, ""))) return;
    const unit = /^\s?(?:%|percent\b)/.exec(text.slice(span[1]));
    results.set(span[0], { value: Number(value), start: span[0], end: span[1] + (unit ? unit[0].length : 0) });
  };
  // Number followed (within a short run of digits, %, range punctuation,
  // footnote marks or a qualifier like "intro"/"variable") by APR.
  const before = new RegExp(`${RATE}(?=${FILLER}*(?:APR|A\\.P\\.R\\.|annual percentage rate))`, "gi");
  for (const hit of findAll(text, before)) add(hit.groups[0], hit.groupSpans[0]);
  // APR followed by a rate in the same sentence: "APR of 21.24%", "APRs from 8.99% to 35.99%",
  // "APRs 5.99-35.99%". The first % of a range is optional.
  const after = new RegExp(
    `(?:APRs?|A\\.P\\.R\\.|annual percentage rates?)\\b[^.!?%\\n,;+]{0,50}?(?<![\\d.])(\\d{1,3}(?:\\.\\d{1,2})?)` +
      `(?:${PERCENT}(?:\\s*(?:-|–|to)\\s*${RATE})?|\\s*(?:-|–|to)\\s*${RATE})`,
    "gi",
  );
  for (const hit of findAll(text, after)) {
    add(hit.groups[0], hit.groupSpans[0]);
    add(hit.groups[1] ?? hit.groups[2], hit.groupSpans[1] ?? hit.groupSpans[2]);
  }
  return [...results.values()].sort((a, b) => a.start - b.start);
}

// A negation word right before a phrase flips its meaning ("we can't guarantee
// approval", "not risk-free"). Only the immediately preceding word counts, so
// "No fees no credit check" is still caught.
export function isNegated(text: string, start: number): boolean {
  const before = text.slice(Math.max(0, start - 12), start).toLowerCase();
  return /\b(?:not|never|cannot|can't|can’t|won't|won’t|isn't|isn’t|aren't|don't|doesn't)\s+$/.test(before);
}
