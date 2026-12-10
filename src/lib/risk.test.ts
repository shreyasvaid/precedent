import { describe, expect, it } from "vitest";
import { computeRisk } from "./risk";

const base = { product: "personal_loan", isAffiliate: false, openFindings: [], claimMatches: ["matched" as const] };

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
  });

  it("fast-lanes only clean, fully matched, in-house assets", () => {
    expect(computeRisk(base)).toEqual({ riskLevel: "low", fastLane: true });
    expect(computeRisk({ ...base, claimMatches: ["matched", "numbers_changed"] }).fastLane).toBe(false);
    expect(computeRisk({ ...base, isAffiliate: true }).fastLane).toBe(false);
    expect(computeRisk({ ...base, openFindings: [{ ruleId: "X", severity: "minor" }] }).fastLane).toBe(false);
    expect(computeRisk({ ...base, claimMatches: [] }).fastLane).toBe(false);
  });
});
