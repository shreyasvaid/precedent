// Post-processing of AI output: where most of the trust comes from.
//  - Quote anchoring: every finding must quote text that is really in the ad.
//    Unanchored findings are dropped and counted (the hallucination guard).
//  - Confidence threshold.
//  - Severity comes from the rule, never from the model.
//  - Add-only: this only produces new findings; fixed findings are never touched.
import { LLM_RULES } from "@/rules/llm-rules";
import type { RuleFinding } from "@/rules/types";
import type { LlmFinding } from "./schema";

export type AnchoredFinding = RuleFinding & { confidence: number };

type Sentence = { start: number; end: number; text: string; isNew?: boolean };

const WORD = /[\p{L}\p{N}]/u;

// Every place the quote appears, as a whole phrase (not inside a longer word).
function occurrences(text: string, quote: string): number[] {
  const found: number[] = [];
  for (let at = text.indexOf(quote); at >= 0; at = text.indexOf(quote, at + 1)) {
    const before = text[at - 1] ?? "";
    const after = text[at + quote.length] ?? "";
    const startsWord = WORD.test(quote[0]);
    const endsWord = WORD.test(quote[quote.length - 1]);
    if ((startsWord && WORD.test(before)) || (endsWord && WORD.test(after))) continue;
    found.push(at);
  }
  return found;
}

// Light normalization for matching only: Unicode, case, whitespace and curly quotes.
function light(s: string): string {
  return s
    .normalize("NFKC")
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/\[NEW\]\s*/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

const SEVERITY = new Map(LLM_RULES.map((r) => [r.id, r.severity]));
const MIN_QUOTE = 4;

export function anchorFindings(
  text: string,
  sentences: Sentence[],
  raw: LlmFinding[],
  minConfidence: number,
): { findings: AnchoredFinding[]; unanchoredDropped: number; lowConfidenceDropped: number } {
  const findings: AnchoredFinding[] = [];
  let unanchoredDropped = 0;
  let lowConfidenceDropped = 0;
  for (const f of raw) {
    if (f.confidence < minConfidence) {
      lowConfidenceDropped++;
      continue;
    }
    const quote = f.quote.replace(/^\[NEW\]\s*/, "").trim();
    let span: { start: number; end: number } | null = null;
    // Prefer a place inside a sentence marked new: that's what the model was
    // asked to judge. Then a place no earlier finding of this rule used.
    const isNewAt = (pos: number) => sentences.some((s) => s.isNew && s.start <= pos && pos < s.end);
    const used = (start: number, end: number) => findings.some((x) => x.ruleId === f.ruleId && x.start === start && x.end === end);
    // 1. Exact quote in the original text: highlight exactly that.
    if (quote.length >= MIN_QUOTE) {
      const spots = occurrences(text, quote).sort((a, b) => Number(isNewAt(b)) - Number(isNewAt(a)) || a - b);
      const pick = spots.find((at) => !used(at, at + quote.length)) ?? spots[0];
      if (pick !== undefined) span = { start: pick, end: pick + quote.length };
    }
    // 2. Otherwise the quote must sit inside one sentence after light
    //    normalization: highlight that sentence.
    if (!span && light(quote).length >= MIN_QUOTE) {
      const hits = sentences.filter((s) => occurrences(light(s.text), light(quote)).length > 0).sort((a, b) => Number(Boolean(b.isNew)) - Number(Boolean(a.isNew)));
      const hit = hits.find((s) => !used(s.start, s.end)) ?? hits[0];
      if (hit) span = { start: hit.start, end: hit.end };
    }
    if (!span) {
      unanchoredDropped++;
      continue;
    }
    // One finding per rule per span: models sometimes repeat themselves.
    if (findings.some((x) => x.ruleId === f.ruleId && x.start === span!.start && x.end === span!.end)) continue;
    findings.push({
      ruleId: f.ruleId,
      severity: SEVERITY.get(f.ruleId) ?? "minor",
      start: span.start,
      end: span.end,
      quote: text.slice(span.start, span.end),
      explanation: f.explanation.trim(),
      suggestedFix: f.suggestedFix.trim(),
      confidence: f.confidence,
    });
  }
  return { findings, unanchoredDropped, lowConfidenceDropped };
}
