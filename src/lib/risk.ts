// Risk level and Fast lane: deterministic and explainable. LLM findings (M4) can
// only add findings, so they can only push risk up, never down.
export type RiskInput = {
  product: string;
  isAffiliate: boolean;
  openFindings: { ruleId: string; severity: "blocker" | "major" | "minor" }[];
  claimMatches: ("matched" | "numbers_changed" | "new")[];
};

export function computeRisk(input: RiskInput): { riskLevel: "low" | "medium" | "high"; fastLane: boolean } {
  const hasBlocker = input.openFindings.some((f) => f.severity === "blocker");
  const hasMajor = input.openFindings.some((f) => f.severity === "major");
  const hasUnmatched = input.claimMatches.some((m) => m !== "matched");

  let riskLevel: "low" | "medium" | "high" = "low";
  if (hasBlocker || (input.isAffiliate && input.product === "mortgage_prequal")) riskLevel = "high";
  else if (hasMajor || (input.isAffiliate && hasUnmatched)) riskLevel = "medium";

  const fastLane =
    riskLevel === "low" &&
    !input.isAffiliate &&
    input.claimMatches.length > 0 &&
    !hasUnmatched &&
    input.openFindings.length === 0 &&
    !input.openFindings.some((f) => f.ruleId === "HIDDEN_TEXT");

  return { riskLevel, fastLane };
}
