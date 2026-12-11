// Risk level and Fast lane: deterministic and explainable. The AI pass can only
// add findings, so it can only push risk up, never down.
import type { ClaimMatch } from "@/lib/claims";

export type RiskInput = {
  product: string;
  isAffiliate: boolean;
  // Findings that aren't dismissed.
  openFindings: { ruleId: string; severity: "blocker" | "major" | "minor" }[];
  // Effective matches: a sentence whose precedent was revoked counts as "new".
  claimMatches: ClaimMatch[];
  // Any HIDDEN_TEXT finding on the version, even a dismissed one.
  hasHiddenText: boolean;
  // The version is identical to one a human approved (same sentences in order;
  // for image assets, same image too).
  matchesApprovedVersion: boolean;
  // A sentence was matched to a precedent that has since been revoked.
  reliesOnRevokedPrecedent: boolean;
};

export function computeRisk(input: RiskInput): { riskLevel: "low" | "medium" | "high"; fastLane: boolean } {
  const hasBlocker = input.openFindings.some((f) => f.severity === "blocker");
  const hasMajor = input.openFindings.some((f) => f.severity === "major");
  const hasUnmatched = input.claimMatches.some((m) => m !== "matched");

  let riskLevel: "low" | "medium" | "high" = "low";
  if (hasBlocker || (input.isAffiliate && input.product === "mortgage_prequal")) riskLevel = "high";
  else if (hasMajor || (input.isAffiliate && hasUnmatched)) riskLevel = "medium";

  // Fast lane = an exact resend of a version a human approved as a whole.
  // Sentences matching one by one isn't enough (dropping or reordering approved
  // sentences, e.g. leaving out a disclosure, changes what the ad says). Lines
  // that never became precedents (headlines, fragments) are fine: the human
  // approved the version they're in. A revoked precedent cancels it.
  const fastLane =
    riskLevel === "low" &&
    !input.isAffiliate &&
    input.claimMatches.length > 0 &&
    input.matchesApprovedVersion &&
    !input.reliesOnRevokedPrecedent &&
    input.openFindings.length === 0 &&
    !input.hasHiddenText;

  return { riskLevel, fastLane };
}

// A sentence matched to a precedent that has since been revoked is treated as new.
export function effectiveMatch(match: ClaimMatch, precedentRevokedAt: Date | null | undefined): ClaimMatch {
  return match !== "new" && precedentRevokedAt ? "new" : match;
}
