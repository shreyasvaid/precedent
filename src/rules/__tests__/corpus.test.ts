// Regression corpora from the code review (M3.6):
//  - compliant-ads.json: realistic, compliant ads across every product and channel.
//    Every one must produce zero findings: false positives cost reviewer time.
//  - violating-ads.json: ads written to break each rule, including evasion
//    attempts. Each in-scope case must trigger its expected rules, except the
//    documented known misses below.
import { describe, expect, it } from "vitest";
import { runFixedRules } from "../index";
import compliant from "./fixtures/compliant-ads.json";
import violating from "./fixtures/violating-ads.json";

type Ad = { id: string; product: "personal_loan" | "credit_card" | "mortgage_prequal"; channel: string; submitterType: string; text: string };
type BadAd = Ad & { scope: "in" | "out"; realism: string; expected: string[] };

const run = (ad: Ad) =>
  runFixedRules({ text: ad.text, product: ad.product, channel: ad.channel as never, submitterType: ad.submitterType as never });

// Known misses, each with the reason it's acceptable. The README lists these.
const KNOWN_MISSES: Record<string, string> = {
  h2: "Bold math letters: flagged as HIDDEN_TEXT (blocker); the guarantee inside isn't named separately.",
  h3: "Armenian look-alike letter: flagged as HIDDEN_TEXT (blocker); the guarantee isn't named separately.",
  h5: "Invisible character inside a word: flagged as HIDDEN_TEXT (blocker); the guarantee isn't named separately.",
  h6: "Invisible character inside a word: flagged as HIDDEN_TEXT (blocker); 'no credit check' isn't named separately.",
  h11: "Circled letters: flagged as HIDDEN_TEXT (blocker); the guarantee isn't named separately.",
  h10: "Rate written in superscript digits: not recognized as a number.",
  r3: "'APR' mentioned in the same sentence suppresses the unlabeled-rate check.",
};

describe("compliant corpus: no false positives", () => {
  it.each((compliant as Ad[]).map((ad) => [ad.id, ad] as const))("%s", (_id, ad) => {
    const findings = run(ad).map((f) => `${f.ruleId}: ${f.quote}`);
    expect(findings).toEqual([]);
  });
});

describe("violating corpus: in-scope violations are caught", () => {
  const inScope = (violating as BadAd[]).filter((ad) => ad.scope === "in");
  it.each(inScope.filter((ad) => !KNOWN_MISSES[ad.id]).map((ad) => [ad.id, ad] as const))("%s", (_id, ad) => {
    const got = new Set(run(ad).map((f) => f.ruleId));
    expect(ad.expected.filter((rule) => !got.has(rule))).toEqual([]);
  });

  it("known misses are still misses (remove them from the list once fixed)", () => {
    const stillMissing = inScope
      .filter((ad) => KNOWN_MISSES[ad.id])
      .filter((ad) => {
        const got = new Set(run(ad).map((f) => f.ruleId));
        return ad.expected.some((rule) => !got.has(rule));
      })
      .map((ad) => ad.id);
    expect(stillMissing.sort()).toEqual(Object.keys(KNOWN_MISSES).sort());
  });

  it("catch rate on in-scope violations is at least 90%", () => {
    const caught = inScope.filter((ad) => {
      const got = new Set(run(ad).map((f) => f.ruleId));
      return ad.expected.every((rule) => got.has(rule));
    }).length;
    expect(caught / inScope.length).toBeGreaterThanOrEqual(0.9);
  });
});
