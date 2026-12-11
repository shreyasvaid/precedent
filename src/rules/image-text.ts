// Image submissions: the text a reviewer reads (pasted, or read from the image
// and possibly edited) must say what the image says. Otherwise a banner reading
// "Guaranteed approval" could pass with clean pasted or edited text. On every
// check we compare the reviewed text with the text read from the image, and run
// the fixed rules on the image's own text too.
import { documentFinding } from "./helpers";
import { runFixedRules } from "./index";
import type { RuleContext, RuleFinding } from "./types";

export const IMAGE_TEXT_MISMATCH = {
  id: "IMAGE_TEXT_MISMATCH",
  title: "Text doesn't match the image",
  severity: "major" as const,
  source: "Company policy",
  description: "The text under review leaves out words that appear in the submitted image.",
};

const words = (s: string) =>
  new Set(
    s
      .normalize("NFKC")
      .toLowerCase()
      .match(/[\p{L}\p{N}][\p{L}\p{N}'%$.]*[\p{L}\p{N}%]|[\p{L}\p{N}]/gu)
      ?.filter((w) => w.length >= 3) ?? [],
  );

export function imageTextFindings(ctx: RuleContext, imageText: string): RuleFinding[] {
  const findings: RuleFinding[] = [];
  const reviewed = words(ctx.text);
  const missing = [...words(imageText)].filter((w) => !reviewed.has(w));
  const imageWordCount = words(imageText).size;
  // A few missing words can be OCR noise; more than that means the texts differ.
  if (missing.length >= 3 && missing.length / Math.max(imageWordCount, 1) >= 0.1) {
    findings.push(
      documentFinding(
        IMAGE_TEXT_MISMATCH,
        `The image contains words the reviewed text doesn't: "${missing.slice(0, 12).join(", ")}"${missing.length > 12 ? ", …" : ""}. Review the image itself, not only the text.`,
        "Make the text match the image, or fix the image.",
      ),
    );
  }
  // Rules that fire on the image's text but not on the reviewed text.
  const reviewedRules = new Set(runFixedRules(ctx).map((f) => f.ruleId));
  const seen = new Set<string>();
  for (const f of runFixedRules({ ...ctx, text: imageText })) {
    if (reviewedRules.has(f.ruleId) || seen.has(f.ruleId)) continue;
    seen.add(f.ruleId);
    findings.push({
      ...f,
      start: null,
      end: null,
      explanation: `In the image${f.quote ? ` ("${f.quote}")` : ""}, not in the reviewed text: ${f.explanation}`,
    });
  }
  return findings;
}
