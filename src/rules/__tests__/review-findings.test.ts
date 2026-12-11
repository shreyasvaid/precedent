// Cases reported by the code review (M3.5). Each one failed before the fix.
import { describe, expect, it } from "vitest";
import type { Channel, Product, SubmitterType } from "@/config/products";
import { statedAprs } from "../helpers";
import { runFixedRules } from "../index";

function run(text: string, opts: { product?: Product; channel?: Channel; submitterType?: SubmitterType } = {}) {
  return runFixedRules({
    text,
    product: opts.product ?? "personal_loan",
    channel: opts.channel ?? "display",
    submitterType: opts.submitterType ?? "in_house",
  });
}
const ids = (text: string, opts?: Parameters<typeof run>[1]) => run(text, opts).map((f) => f.ruleId);

describe("APR spans point at the rate", () => {
  it("uses the captured rate, not the first digit after APR", () => {
    const text = "Intro APR for 12 months: 0% on purchases.";
    const [apr] = statedAprs(text);
    expect(apr.value).toBe(0);
    expect(text.slice(apr.start, apr.end)).toBe("0%");
  });

  it("includes the % sign when there's a space before it", () => {
    const text = "APR of 5.99 % for 36 months.";
    const [apr] = statedAprs(text);
    expect(text.slice(apr.start, apr.end)).toBe("5.99 %");
  });

  it("doesn't read a percentage in the next sentence as an APR", () => {
    expect(statedAprs("8.99% APR! Our interest is 5%.").map((a) => a.value)).toEqual([8.99]);
  });

  it("ignores an autopay discount when checking the rate sheet", () => {
    expect(ids("Rates from 8.99% APR, including a 0.25% APR autopay discount.")).not.toContain("RATE_SHEET_MISMATCH");
  });
});

describe("no false positives on ordinary copy", () => {
  it("emoji with joiners are not hidden text", () => {
    expect(ids("Family plans for everyone 👨\u200D👩\u200D👧 and 👩\u200D💻 too.")).not.toContain("HIDDEN_TEXT");
  });

  it.each([
    "Over 95% of customers rate us 5 stars.",
    "Join 90% of applicants who check your rate online first",
    "Low rates! Save 20% on origination fees",
    "Balance transfer fee: 3% of each transfer; intro rate applies.",
  ])("percentages that aren't rates: %s", (text) => {
    expect(ids(text)).not.toContain("REGZ_RATE_AS_APR");
  });

  it("SMS carrier boilerplate isn't a rate", () => {
    expect(ids("ClearPath: Earn 2% cash back! Msg&data rates may apply. Reply STOP to opt out.", { channel: "sms", product: "credit_card" })).not.toContain(
      "REGZ_RATE_AS_APR",
    );
  });

  it("a line break between the rate and APR still counts as labeled", () => {
    expect(ids("Rates from 8.99%\nAPR applies")).not.toContain("REGZ_RATE_AS_APR");
  });

  it("'guaranteed.' ending one sentence and 'Approval' starting the next is not a guarantee", () => {
    expect(ids("Your rate is locked and guaranteed. Approval usually takes one business day.")).not.toContain("PROHIBITED_GUARANTEE");
  });

  it("'free money-saving' is not 'free money'", () => {
    expect(ids("Download our free money-saving guide.")).not.toContain("PROHIBITED_GUARANTEE");
  });

  it("a savings amount is not a payment amount", () => {
    expect(ids("Consolidate your debt and save $300 a month.")).not.toContain("REGZ_CLOSED_TRIGGER");
  });

  it("'introductory' later in the same sentence labels the rate", () => {
    const text = "0% APR on purchases for 12 months with our introductory offer, then 20.24%–29.24% variable APR.";
    expect(ids(text, { product: "credit_card" })).not.toContain("REGZ_INTRO_RATE");
  });

  it("a full state name counts as a postal address", () => {
    const text = "Check your rate.\nClearPath Financial, LLC, 100 Example Street, Austin, Texas 78701\nUnsubscribe";
    expect(ids(text, { channel: "email" })).not.toContain("CANSPAM_EMAIL");
  });
});

describe("no false negatives on obvious violations", () => {
  it.each(["No fees no credit check apply today", "No paperwork guaranteed approval."])("negation only counts right before the phrase: %s", (text) => {
    expect(ids(text)).toContain("PROHIBITED_GUARANTEE");
  });

  it.each(["Get a 36-month personal loan today.", "Repay in 2-5 years with fixed payments.", "Loan terms of 24 to 60 months.", "Only $199 per mo. for your new loan."])(
    "trigger terms without an APR: %s",
    (text) => {
      expect(ids(text)).toContain("REGZ_CLOSED_TRIGGER");
    },
  );

  it("an unrelated 'N months' doesn't satisfy the repayment terms", () => {
    const f = run("Payments as low as $199/mo. Rates 8.99%-35.99% APR. 12 months of free credit monitoring.").filter(
      (x) => x.ruleId === "REGZ_CLOSED_TRIGGER",
    );
    expect(f).toHaveLength(1);
    expect(f[0].explanation).toMatch(/repayment terms/);
  });

  it("full-width letters are evasive text", () => {
    expect(ids("Ｇｕａｒａｎｔｅｅｄ ａｐｐｒｏｖａｌ")).toContain("HIDDEN_TEXT");
  });

  it("right-to-left override characters are evasive text", () => {
    expect(ids("Apply now \u202Elavorppa deetnaraug\u202C today")).toContain("HIDDEN_TEXT");
  });
});
