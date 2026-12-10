import { describe, expect, it } from "vitest";
import { hashClaim } from "./claims";
import { overlaps, preflight } from "./preflight";

describe("preflight", () => {
  it("returns rule findings and sentence matches together", () => {
    const approved = "Check your rate in minutes.";
    const { exactHash, templateHash } = hashClaim(approved, { product: "personal_loan", channelGroup: "ads" });
    const ref = { id: 7, exampleText: approved };
    const result = preflight(
      { text: "Check your rate in minutes. Guaranteed approval!", product: "personal_loan", channel: "display", submitterType: "in_house" },
      { byExact: new Map([[exactHash, ref]]), byTemplate: new Map([[templateHash, ref]]) },
    );
    expect(result.claims.map((c) => c.match)).toEqual(["matched", "new"]);
    expect(result.findings.map((f) => f.ruleId)).toContain("PROHIBITED_GUARANTEE");
    const guarantee = result.findings.find((f) => f.ruleId === "PROHIBITED_GUARANTEE")!;
    expect(overlaps(guarantee, result.claims[1])).toBe(true);
    expect(overlaps(guarantee, result.claims[0])).toBe(false);
  });
});
