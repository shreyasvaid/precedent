import { describe, expect, it } from "vitest";
import { decisionEmail, demoAddress, resubmittedEmail, ruleTitle } from "./emails";

const base = { assetTitle: "Spring email", versionNo: 2, submitterName: "Maya Chen", reviewerName: "Jordan Lee", note: null, acceptedFindings: [], precedentsCreated: 0 };

describe("notification emails", () => {
  it("changes requested: note and a checklist of accepted findings only", () => {
    const e = decisionEmail({
      ...base,
      decision: "changes_requested",
      note: "Add the APR next to the payment.",
      acceptedFindings: [{ ruleId: "REGZ_CLOSED_TRIGGER", quote: "$199/month", suggestedFix: "Add the APR" }],
    });
    expect(e.subject).toBe('Changes requested: "Spring email" (v2)');
    expect(e.body).toMatch(/^Hi Maya,/);
    expect(e.body).toContain("Add the APR next to the payment.");
    expect(e.body).toContain(`☐ ${ruleTitle("REGZ_CLOSED_TRIGGER")}: "$199/month" (Add the APR)`);
  });

  it("approved: states the approval is bound to this version and counts new precedents", () => {
    const e = decisionEmail({ ...base, decision: "approved", precedentsCreated: 3 });
    expect(e.subject).toBe('Approved: "Spring email" (v2)');
    expect(e.body).toContain("covers exactly this version");
    expect(e.body).toContain("3 new sentences were added");
    expect(decisionEmail({ ...base, decision: "approved", precedentsCreated: 1 }).body).toContain("1 new sentence was added");
    expect(decisionEmail({ ...base, decision: "approved" }).body).not.toContain("added to the approved library");
  });

  it("resubmitted: goes to the reviewer and points at the unchanged-sentence markers", () => {
    const e = resubmittedEmail({ assetTitle: "Spring email", versionNo: 3, submitterName: "Maya Chen", reviewerName: "Jordan Lee" });
    expect(e.subject).toBe('Resubmitted: "Spring email" (v3)');
    expect(e.body).toMatch(/^Hi Jordan,/);
    expect(e.body).toContain("unchanged since v2");
  });

  it("uses fictional addresses and falls back to the rule id for unknown rules", () => {
    expect(demoAddress("Maya Chen")).toBe("maya.chen@clearpath.example");
    expect(ruleTitle("NOT_A_RULE")).toBe("NOT_A_RULE");
  });
});
