import { describe, expect, it } from "vitest";
import {
  contentHash,
  hashClaim,
  matchClaims,
  normalizeExact,
  normalizeTemplate,
  numberChanges,
  precedentEligibility,
  segment,
  type ClaimKey,
  type PrecedentIndex,
} from "./claims";

const key: ClaimKey = { product: "personal_loan", channelGroup: "ads" };

function indexOf(sentences: string[], k: ClaimKey = key): PrecedentIndex {
  const byExact = new Map();
  const byTemplate = new Map();
  sentences.forEach((s, i) => {
    const { exactHash, templateHash } = hashClaim(s, k);
    byExact.set(exactHash, { id: i + 1, exampleText: s });
    byTemplate.set(templateHash, { id: i + 1, exampleText: s });
  });
  return { byExact, byTemplate };
}

describe("segment", () => {
  it("doesn't split decimals like 8.99%", () => {
    expect(segment("Rates from 8.99% APR. Apply today!").map((c) => c.text)).toEqual([
      "Rates from 8.99% APR.",
      "Apply today!",
    ]);
  });

  it("splits bullet lines and keeps offsets pointing at the original text", () => {
    const text = "  Fast funding.\n\n• No prepayment penalty\n• Fixed rates  ";
    const claims = segment(text);
    expect(claims.map((c) => c.text)).toEqual(["Fast funding.", "• No prepayment penalty", "• Fixed rates"]);
    for (const c of claims) expect(text.slice(c.start, c.end)).toBe(c.text);
  });

  it("returns nothing for blank input", () => {
    expect(segment("  \n ")).toEqual([]);
  });
});

describe("normalization", () => {
  it("ignores case, extra whitespace and zero-width characters", () => {
    expect(normalizeExact("Check  your\u200B Rate")).toBe(normalizeExact("check your rate"));
  });

  it("replaces numbers with a slot in the template form", () => {
    expect(normalizeTemplate("0% APR for 12 months")).toBe("{n}% apr for {n} months");
  });
});

describe("matchClaims", () => {
  it("matches an approved sentence exactly", () => {
    const [c] = matchClaims("Check your rate in minutes.", key, indexOf(["Check your rate in minutes."]));
    expect(c.match).toBe("matched");
    expect(c.precedent?.id).toBe(1);
  });

  it("treats 12 vs 21 months as numbers_changed, never matched", () => {
    const [c] = matchClaims("0% intro APR for 21 months.", key, indexOf(["0% intro APR for 12 months."]));
    expect(c.match).toBe("numbers_changed");
  });

  it("treats a $0 fee vs a $99 fee as numbers_changed", () => {
    const [c] = matchClaims("$99 annual fee.", key, indexOf(["$0 annual fee."]));
    expect(c.match).toBe("numbers_changed");
  });

  it("does not match across products", () => {
    const [c] = matchClaims(
      "Check your rate in minutes.",
      { product: "mortgage_prequal", channelGroup: "ads" },
      indexOf(["Check your rate in minutes."]),
    );
    expect(c.match).toBe("new");
  });

  it("a new rate sheet version invalidates precedents, even without numbers", () => {
    const old = indexOf(["No origination fee."], { ...key, rateSheetVersion: "2026-06-01" });
    const [c] = matchClaims("No origination fee.", key, old);
    expect(c.match).toBe("new");
  });

  it("mixes matched and new sentences in one asset", () => {
    const claims = matchClaims(
      "Check your rate in minutes. Guaranteed approval!",
      key,
      indexOf(["Check your rate in minutes."]),
    );
    expect(claims.map((c) => c.match)).toEqual(["matched", "new"]);
  });
});

describe("numberChanges", () => {
  it("lists the numbers that differ", () => {
    expect(numberChanges("0% APR for 12 months", "0% APR for 21 months")).toEqual([{ from: "12", to: "21" }]);
  });
});

describe("precedentEligibility", () => {
  const base = { hasFinding: false, assetHasHiddenText: false };

  it("allows a plain sentence", () => {
    expect(precedentEligibility({ sentence: "Check your rate in minutes.", ...base }).eligible).toBe(true);
  });

  it("rejects sentences that rely on a footnote or terms elsewhere", () => {
    expect(precedentEligibility({ sentence: "Rates as low as 8.99% APR*", ...base }).eligible).toBe(false);
    expect(precedentEligibility({ sentence: "No fees. See terms for details.", ...base }).eligible).toBe(false);
  });

  it("rejects sentences with a finding, and anything in an asset with hidden text", () => {
    expect(precedentEligibility({ sentence: "Fast funding.", hasFinding: true, assetHasHiddenText: false }).eligible).toBe(false);
    expect(precedentEligibility({ sentence: "Fast funding.", hasFinding: false, assetHasHiddenText: true }).eligible).toBe(false);
  });
});

describe("contentHash", () => {
  it("changes when the image changes, even if the text doesn't", () => {
    expect(contentHash("Same text", Buffer.from("a"))).not.toBe(contentHash("Same text", Buffer.from("b")));
    expect(contentHash("Same text")).not.toBe(contentHash("Same text", Buffer.from("")));
  });
});

describe("number extraction (review fix)", () => {
  it("keeps thousands separators but drops list commas", () => {
    expect(numberChanges("Choose 12, 24 or 36 months. Up to $40,000.", "Choose 18, 24 or 36 months. Up to $45,000.")).toEqual([
      { from: "12", to: "18" },
      { from: "40,000", to: "45,000" },
    ]);
  });
});
