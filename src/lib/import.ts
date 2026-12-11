// Importing copy that compliance approved before this tool existed (for example
// rows from the old Excel tracker), so the precedent library isn't empty on day
// one. Imported sentences go through the same checks as an approval: each must
// be a complete sentence, not depend on a footnote, and not be flagged by any
// fixed rule. Nothing about the past approval is taken on trust.
import type { Channel, Product, SubmitterType } from "@/config/products";
import { channelGroupOf, matchClaims, precedentEligibility, type MatchedClaim, type PrecedentIndex } from "@/lib/claims";
import { overlaps } from "@/lib/preflight";
import { runFixedRules } from "@/rules";

export type ImportOutcome =
  | { sentence: MatchedClaim; result: "import" }
  | { sentence: MatchedClaim; result: "skip"; reason: string };

export function planImport(
  text: string,
  scope: { product: Product; channel: Channel; submitterType?: SubmitterType },
  index: PrecedentIndex,
  // Sentences a reviewer revoked: an import can't quietly bring them back.
  revoked: Map<string, string> = new Map(),
): ImportOutcome[] {
  const claims = matchClaims(text, { product: scope.product, channelGroup: channelGroupOf(scope.channel) }, index);
  const findings = runFixedRules({ text, product: scope.product, channel: scope.channel, submitterType: scope.submitterType ?? "in_house" });
  const hasHiddenText = findings.some((f) => f.ruleId === "HIDDEN_TEXT");
  const seen = new Set<string>();
  return claims.map((c, i): ImportOutcome => {
    if (c.match === "matched" || seen.has(c.exactHash)) return { sentence: c, result: "skip", reason: "Already in the library" };
    if (revoked.has(c.exactHash)) return { sentence: c, result: "skip", reason: `Revoked earlier: ${revoked.get(c.exactHash)}` };
    const flagged = findings.find((f) => overlaps(f, c));
    if (flagged) return { sentence: c, result: "skip", reason: `Flagged by a rule (${flagged.ruleId})` };
    const { eligible, reason } = precedentEligibility({
      sentence: c.text,
      nextSentence: claims[i + 1]?.text ?? null,
      hasFinding: false,
      assetHasHiddenText: hasHiddenText,
    });
    if (!eligible) return { sentence: c, result: "skip", reason: reason ?? "Not reusable" };
    seen.add(c.exactHash);
    return { sentence: c, result: "import" };
  });
}
