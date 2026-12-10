import type { Rule, RuleContext, RuleFinding } from "./types";

export type Hit = { start: number; end: number; text: string; groups: (string | undefined)[] };

// Every match of a pattern, with offsets into the original text.
export function findAll(text: string, pattern: RegExp): Hit[] {
  const flags = pattern.flags.includes("g") ? pattern.flags : pattern.flags + "g";
  const re = new RegExp(pattern.source, flags);
  return [...text.matchAll(re)].map((m) => ({
    start: m.index,
    end: m.index + m[0].length,
    text: m[0],
    groups: m.slice(1),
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

// Text within `radius` characters of a span, clipped to the surrounding sentence
// so a disclosure in a different sentence doesn't count as "next to" the claim.
export function nearby(text: string, start: number, end: number, radius: number): string {
  const sentenceStart = Math.max(
    text.lastIndexOf(". ", start - 1) + 1,
    text.lastIndexOf("\n", start - 1) + 1,
    0,
  );
  const nextStop = [text.indexOf(". ", end), text.indexOf("\n", end)].filter((i) => i >= 0);
  const sentenceEnd = nextStop.length ? Math.min(...nextStop) : text.length;
  return text.slice(Math.max(sentenceStart, start - radius), Math.min(sentenceEnd, end + radius));
}

export const APR_WORDS = /\bAPRs?\b|annual percentage rate/i;

// A stated APR value, e.g. "8.99% APR", "8.99%-35.99% APR", "APR of 21.24%".
// Returns each numeric value with the span of its number.
export function statedAprs(text: string): { value: number; start: number; end: number }[] {
  const results = new Map<number, { value: number; start: number; end: number }>();
  // Number followed (within a short run of digits/%/range punctuation) by APR.
  for (const hit of findAll(text, /(?<![\d.])(\d{1,2}(?:\.\d{1,2})?)\s?%(?=(?:\s|\d|\.|%|-|–|to|\(|intro(?:ductory)?|promotional|variable|fixed)*\s*(?:APR|annual percentage rate))/gi)) {
    results.set(hit.start, { value: Number(hit.groups[0]), start: hit.start, end: hit.end });
  }
  // APR followed by a number: "APR of 21.24%", "APRs from 8.99% to 35.99%".
  for (const hit of findAll(text, /(?:APRs?|annual percentage rates?)\b[^.%\n]{0,25}?(?<![\d.])(\d{1,2}(?:\.\d{1,2})?)\s?%(?:\s*(?:-|–|to)\s*(\d{1,2}(?:\.\d{1,2})?)\s?%)?/gi)) {
    const first = hit.text.search(/\d/);
    const firstStart = hit.start + first;
    const firstLen = hit.groups[0]!.length;
    results.set(firstStart, { value: Number(hit.groups[0]), start: firstStart, end: firstStart + firstLen + 1 });
    if (hit.groups[1]) {
      const secondStart = hit.start + hit.text.lastIndexOf(hit.groups[1]);
      results.set(secondStart, { value: Number(hit.groups[1]), start: secondStart, end: secondStart + hit.groups[1].length + 1 });
    }
  }
  return [...results.values()].sort((a, b) => a.start - b.start);
}

// "not", "can't", "never" shortly before a phrase flips its meaning.
export function isNegated(text: string, start: number): boolean {
  const before = text.slice(Math.max(0, start - 15), start).toLowerCase();
  return /\b(?:not|no|never|cannot|can't|won't|isn't|aren't|don't)\s+(?:\w+\s+)?$/.test(before);
}
