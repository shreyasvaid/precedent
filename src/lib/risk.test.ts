import { describe, expect, it } from "vitest";
import { computeRisk, effectiveMatch, type RiskInput } from "./risk";

const base: RiskInput = {
  product: "personal_loan",
  isAffiliate: false,
  openFindings: [],
  claimMatches: ["matched"],
  hasHiddenText: false,
  matchesApprovedVersion: true,
  reliesOnRevokedPrecedent: false,
};

describe("computeRisk", () => {
  it("is high with an open blocker", () => {
    expect(computeRisk({ ...base, openFindings: [{ ruleId: "X", severity: "blocker" }] }).riskLevel).toBe("high");
  });

  it("is high for any affiliate mortgage asset", () => {
    expect(computeRisk({ ...base, product: "mortgage_prequal", isAffiliate: true }).riskLevel).toBe("high");
  });

  it("is medium with an open major, or new sentences from an affiliate", () => {
    expect(computeRisk({ ...base, openFindings: [{ ruleId: "X", severity: "major" }] }).riskLevel).toBe("medium");
    expect(computeRisk({ ...base, isAffiliate: true, claimMatches: ["new"] }).riskLevel).toBe("medium");
    expect(computeRisk({ ...base, isAffiliate: true, claimMatches: ["numbers_changed"] }).riskLevel).toBe("medium");
  });

  it("is low for clean in-house copy, even if it's new", () => {
    expect(computeRisk({ ...base, claimMatches: ["new"], matchesApprovedVersion: false }).riskLevel).toBe("low");
  });

  it("fast-lanes only a clean, in-house resend of a whole approved version", () => {
    expect(computeRisk(base)).toEqual({ riskLevel: "low", fastLane: true });
  });

  it("an exact resend still qualifies when some lines (headlines) never became precedents", () => {
    expect(computeRisk({ ...base, claimMatches: ["new", "matched"] }).fastLane).toBe(true);
  });

  it.each<[string, Partial<RiskInput>]>([
    ["a sentence relies on a revoked precedent", { reliesOnRevokedPrecedent: true }],
    ["every sentence matches but not as one approved version (dropped or reordered)", { matchesApprovedVersion: false }],
    ["it comes from an affiliate", { isAffiliate: true }],
    ["any finding is open", { openFindings: [{ ruleId: "X", severity: "minor" }] }],
    ["it had hidden text, even if that finding was dismissed", { hasHiddenText: true }],
    ["it has no sentences", { claimMatches: [] }],
  ])("no Fast lane when %s", (_label, change) => {
    expect(computeRisk({ ...base, ...change }).fastLane).toBe(false);
  });
});

describe("effectiveMatch", () => {
  it("treats a match to a revoked precedent as new", () => {
    expect(effectiveMatch("matched", new Date())).toBe("new");
    expect(effectiveMatch("numbers_changed", new Date())).toBe("new");
    expect(effectiveMatch("matched", null)).toBe("matched");
    expect(effectiveMatch("new", null)).toBe("new");
  });
});
