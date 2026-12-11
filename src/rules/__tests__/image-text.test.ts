import { describe, expect, it } from "vitest";
import { imageTextFindings } from "../image-text";

const ctx = (text: string) => ({ text, product: "personal_loan" as const, channel: "display" as const, submitterType: "in_house" as const });
const IMAGE = "ClearPath Personal Loans\nPayments as low as $199/mo!\nGuaranteed approval. Apply in minutes.\nclearpath.example";

describe("imageTextFindings", () => {
  it("flags clean pasted copy that leaves out the image's violations", () => {
    const f = imageTextFindings(ctx("ClearPath Personal Loans. Check your rate in minutes."), IMAGE);
    const ids = f.map((x) => x.ruleId);
    expect(ids).toContain("IMAGE_TEXT_MISMATCH");
    expect(ids).toContain("PROHIBITED_GUARANTEE");
    expect(ids).toContain("REGZ_CLOSED_TRIGGER");
    expect(f.every((x) => x.start === null)).toBe(true); // document-level: the image has no text offsets
    expect(f.find((x) => x.ruleId === "PROHIBITED_GUARANTEE")!.explanation).toMatch(/^In the image/);
  });

  it("adds nothing when the reviewed text is the image's text", () => {
    expect(imageTextFindings(ctx(IMAGE), IMAGE)).toEqual([]);
  });

  it("doesn't repeat a rule that already fires on the reviewed text", () => {
    const f = imageTextFindings(ctx(IMAGE.replace("clearpath.example", "")), IMAGE);
    expect(f.map((x) => x.ruleId)).not.toContain("PROHIBITED_GUARANTEE");
  });

  it("tolerates a little OCR noise", () => {
    const noisy = IMAGE.replace("minutes", "minutcs");
    expect(imageTextFindings(ctx(IMAGE), noisy).map((x) => x.ruleId)).not.toContain("IMAGE_TEXT_MISMATCH");
  });
});
