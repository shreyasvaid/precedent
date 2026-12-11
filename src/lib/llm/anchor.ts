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

type Sentence = { start: number; end: number; text: string };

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
    // 1. Exact quote in the original text: highlight exactly that.
    const at = quote.length >= MIN_QUOTE ? text.indexOf(quote) : -1;
    if (at >= 0) span = { start: at, end: at + quote.length };
    // 2. Otherwise the quote must sit inside one sentence after light
    //    normalization: highlight that sentence.
    if (!span && light(quote).length >= MIN_QUOTE) {
      const hit = sentences.find((s) => light(s.text).includes(light(quote)));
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
