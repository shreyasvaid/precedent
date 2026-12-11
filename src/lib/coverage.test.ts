// Tests added after mutation testing and the precedent-safety review (M3.6).
import { describe, expect, it } from "vitest";
import { hashClaim, matchClaims, numberChanges, precedentEligibility, sequenceHash } from "./claims";
import { overlaps, preflight } from "./preflight";
import { requestChangesBlockers } from "./review";
import { decodeSession, encodeSession } from "./session-token";

describe("channel group is part of the precedent key", () => {
  it("a sentence approved for ads doesn't match in an email", () => {
    const s = "Check your rate in minutes.";
    const { exactHash, templateHash } = hashClaim(s, { product: "personal_loan", channelGroup: "ads" });
    const ref = { id: 1, exampleText: s };
    const index = { byExact: new Map([[exactHash, ref]]), byTemplate: new Map([[templateHash, ref]]) };
    const email = preflight({ text: s, product: "personal_loan", channel: "email", submitterType: "in_house" }, index);
    const display = preflight({ text: s, product: "personal_loan", channel: "display", submitterType: "in_house" }, index);
    expect(email.claims[0].match).toBe("new");
    expect(display.claims[0].match).toBe("matched");
  });
});

describe("overlaps", () => {
  it("a finding that only touches a sentence's edge doesn't overlap it", () => {
    expect(overlaps({ start: 0, end: 10 }, { start: 10, end: 20 })).toBe(false);
    expect(overlaps({ start: 20, end: 25 }, { start: 10, end: 20 })).toBe(false);
    expect(overlaps({ start: 9, end: 11 }, { start: 10, end: 20 })).toBe(true);
    expect(overlaps({ start: null, end: null }, { start: 10, end: 20 })).toBe(false);
  });
});

describe("numberChanges with different counts", () => {
  it("shows numbers added or removed", () => {
    expect(numberChanges("Up to $40,000.", "Up to $40,000 over 60 months.")).toEqual([{ from: "—", to: "60" }]);
    expect(numberChanges("Up to $40,000 over 60 months.", "Up to $40,000.")).toEqual([{ from: "60", to: "—" }]);
  });
});

describe("persona cookie", () => {
  it("rejects user id 0 even when correctly signed", () => {
    expect(decodeSession(encodeSession(0, "secret"), "secret")).toBeNull();
  });
});

describe("requestChangesBlockers", () => {
  const base = { reviewerId: 4, submitterId: 1, status: "in_review", note: "", acceptedFindings: 0 };
  it("a whitespace-only note doesn't count", () => {
    expect(requestChangesBlockers({ ...base, note: "   \n " }).map((b) => b.code)).toEqual(["needs-note"]);
  });
  it("refuses assets that aren't in review", () => {
    expect(requestChangesBlockers({ ...base, note: "x", status: "approved" }).map((b) => b.code)).toEqual(["not-in-review"]);
  });
});

describe("precedent safety (review fixes)", () => {
  const base = { hasFinding: false, assetHasHiddenText: false };
  const eligible = (sentence: string, nextSentence: string | null = null) => precedentEligibility({ sentence, nextSentence, ...base }).eligible;

  it("a line cut mid-sentence is not a precedent", () => {
    expect(eligible("Checking your rate won't affect your credit score,", "but applying will result in a hard inquiry.")).toBe(false);
  });
  it("a sentence whose next piece starts lowercase is not a precedent", () => {
    expect(eligible("Get a decision in minutes.", "for qualified applicants.")).toBe(false);
  });
  it("a piece ending at an abbreviation is not a precedent", () => {
    expect(eligible("Offer available to U.S.", "Residents only.")).toBe(false);
  });
  it("headings without punctuation are not precedents", () => {
    expect(eligible("Fast funding")).toBe(false);
  });
  it.each(["Rates as low as 8.99% APR (1).", "Fees apply [2].", "Rates from 8.99% APR∗.", "Terms apply.", "Restrictions may apply.", "See our disclosures.", "See full terms."])(
    "'%s' depends on context elsewhere",
    (s) => {
      expect(eligible(s)).toBe(false);
    },
  );
  it("special Unicode forms never match or become precedents", () => {
    const plain = "Borrow up to $1000 today.";
    const styled = "Borrow up to $1⁰⁰⁰ today.";
    const key = { product: "personal_loan" as const, channelGroup: "web" as const };
    const { exactHash, templateHash } = hashClaim(plain, key);
    const ref = { id: 1, exampleText: plain };
    const [c] = matchClaims(styled, key, { byExact: new Map([[exactHash, ref]]), byTemplate: new Map([[templateHash, ref]]) });
    expect(c.match).toBe("new");
    expect(eligible(styled)).toBe(false);
  });
  it("complete sentences are still eligible", () => {
    expect(eligible("Check your rate in minutes.", "Funds as soon as the next business day.")).toBe(true);
    expect(eligible("Questions? Call us.")).toBe(true);
  });
  it("the version fingerprint depends on sentence order and on every sentence", () => {
    expect(sequenceHash(["a", "b"])).not.toBe(sequenceHash(["b", "a"]));
    expect(sequenceHash(["a", "b"])).not.toBe(sequenceHash(["a"]));
    expect(sequenceHash(["a", "b"])).toBe(sequenceHash(["a", "b"]));
  });
});
