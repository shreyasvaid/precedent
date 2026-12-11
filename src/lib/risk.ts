// Risk level and Fast lane: deterministic and explainable. LLM findings (M4) can
// only add findings, so they can only push risk up, never down.
export type ClaimMatch = "matched" | "numbers_changed" | "new";

export type RiskInput = {
  product: string;
  isAffiliate: boolean;
  // Findings that aren't dismissed.
  openFindings: { ruleId: string; severity: "blocker" | "major" | "minor" }[];
  // Effective matches: a sentence whose precedent was revoked counts as "new".
  claimMatches: ClaimMatch[];
  // Any HIDDEN_TEXT finding on the version, even a dismissed one.
  hasHiddenText: boolean;
  // The version's sentences, in order, are identical to an approved version's.
  matchesApprovedVersion: boolean;
};

export function computeRisk(input: RiskInput): { riskLevel: "low" | "medium" | "high"; fastLane: boolean } {
  const hasBlocker = input.openFindings.some((f) => f.severity === "blocker");
  const hasMajor = input.openFindings.some((f) => f.severity === "major");
  const hasUnmatched = input.claimMatches.some((m) => m !== "matched");

  let riskLevel: "low" | "medium" | "high" = "low";
  if (hasBlocker || (input.isAffiliate && input.product === "mortgage_prequal")) riskLevel = "high";
  else if (hasMajor || (input.isAffiliate && hasUnmatched)) riskLevel = "medium";

  // Fast lane = a resend of copy that was already approved as a whole. Every
  // sentence matching on its own isn't enough: dropping or reordering approved
  // sentences (e.g. leaving out a disclosure) changes what the ad says.
  const fastLane =
    riskLevel === "low" &&
    !input.isAffiliate &&
    input.claimMatches.length > 0 &&
    !hasUnmatched &&
    input.matchesApprovedVersion &&
    input.openFindings.length === 0 &&
    !input.hasHiddenText;

  return { riskLevel, fastLane };
}

// A sentence matched to a precedent that has since been revoked is treated as new.
export function effectiveMatch(match: ClaimMatch, precedentRevokedAt: Date | null | undefined): ClaimMatch {
  return match !== "new" && precedentRevokedAt ? "new" : match;
}
