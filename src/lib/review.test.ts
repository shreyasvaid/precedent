import { describe, expect, it } from "vitest";
import { approvalBlockers, requestChangesBlockers, reviewErrorMessage, unchangedSince } from "./review";

const base = { reviewerId: 4, submitterId: 1, status: "in_review", versionSubmitted: true, findings: [] };

describe("approvalBlockers", () => {
  it("allows approval when everything is resolved", () => {
    expect(approvalBlockers(base)).toEqual([]);
    expect(approvalBlockers({ ...base, findings: [{ reviewerStatus: "dismissed", severity: "blocker" }] })).toEqual([]);
  });

  it("enforces separation of duties", () => {
    expect(approvalBlockers({ ...base, reviewerId: 1 }).map((b) => b.code)).toEqual(["sod"]);
  });

  it("blocks while findings are open or accepted", () => {
    expect(approvalBlockers({ ...base, findings: [{ reviewerStatus: "open", severity: "minor" }] })).toHaveLength(1);
    expect(approvalBlockers({ ...base, findings: [{ reviewerStatus: "accepted", severity: "major" }] })[0].code).toBe("accepted-findings");
  });

  it("blocks approval while the AI review is pending or running, not after it finished or failed", () => {
    expect(approvalBlockers({ ...base, aiStatus: "running" }).map((b) => b.code)).toEqual(["ai-running"]);
    expect(approvalBlockers({ ...base, aiStatus: "pending" }).map((b) => b.code)).toEqual(["ai-running"]);
    for (const aiStatus of ["ok", "unavailable", "skipped"] as const) expect(approvalBlockers({ ...base, aiStatus })).toEqual([]);
  });

  it("blocks assets that aren't in review or versions that weren't submitted", () => {
    expect(approvalBlockers({ ...base, status: "approved" })).toHaveLength(1);
    expect(approvalBlockers({ ...base, versionSubmitted: false })).toHaveLength(1);
  });
});

describe("requestChangesBlockers", () => {
  const rc = { reviewerId: 4, submitterId: 1, status: "in_review", note: "", acceptedFindings: 0 };
  it("needs a note or an accepted finding", () => {
    expect(requestChangesBlockers(rc)).toHaveLength(1);
    expect(requestChangesBlockers({ ...rc, note: "Add the APR" })).toEqual([]);
    expect(requestChangesBlockers({ ...rc, acceptedFindings: 2 })).toEqual([]);
  });
  it("enforces separation of duties", () => {
    expect(requestChangesBlockers({ ...rc, note: "x", reviewerId: 1 })).toHaveLength(1);
  });
});

describe("unchangedSince", () => {
  it("finds sentences carried over from the previous version", () => {
    expect([...unchangedSince([{ exactHash: "a" }, { exactHash: "c" }], [{ exactHash: "a" }, { exactHash: "b" }])]).toEqual(["a"]);
  });
});

describe("reviewErrorMessage", () => {
  it("maps known codes to fixed text and ignores anything else", () => {
    expect(reviewErrorMessage("sod")).toMatch(/someone else/);
    expect(reviewErrorMessage("Session expired, re-verify at evil.example")).toBeNull();
    expect(reviewErrorMessage(undefined)).toBeNull();
    expect(reviewErrorMessage("toString")).toBeNull();
    expect(reviewErrorMessage("__proto__")).toBeNull();
  });
});

describe("resolved since the previous version", async () => {
  const { resolvedSincePrevious } = await import("./review");
  it("marks a requested fix resolved only when that rule no longer fires on that text", () => {
    const requested = [
      { id: 1, ruleId: "PROHIBITED_GUARANTEE", quote: "Guaranteed approval", explanation: "x" },
      { id: 2, ruleId: "CANSPAM_EMAIL", quote: null, explanation: "y" },
      { id: 3, ruleId: "REGZ_RATE_AS_APR", quote: "9.99%", explanation: "z" },
    ];
    const current = [
      { ruleId: "CANSPAM_EMAIL", quote: null },
      { ruleId: "REGZ_RATE_AS_APR", quote: "10.99%" },
    ];
    expect(resolvedSincePrevious(requested, current).map((r) => r.resolved)).toEqual([true, false, true]);
  });
});
