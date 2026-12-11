import { describe, expect, it } from "vitest";
import { csvCell, toCsv } from "./csv";
import { planImport } from "./import";
import { hashClaim } from "./claims";

describe("csv", () => {
  it("quotes every cell and escapes quotes", () => {
    expect(toCsv(["a", "b"], [["x", 'say "hi"']])).toBe('"a","b"\r\n"x","say ""hi"""\r\n');
  });
  it("neutralizes spreadsheet formulas", () => {
    for (const evil of ["=HYPERLINK(\"http://evil\")", "+1+1", "-2", "@SUM(A1)", "\tx"]) expect(csvCell(evil).startsWith(`"'`)).toBe(true);
    expect(csvCell("Rates from 8.99% APR")).toBe('"Rates from 8.99% APR"');
  });
  it("formats dates and empty values", () => {
    expect(csvCell(new Date("2026-12-01T00:00:00Z"))).toBe('"2026-12-01T00:00:00.000Z"');
    expect(csvCell(null)).toBe('""');
  });
});

describe("planImport", () => {
  const scope = { product: "personal_loan" as const, channel: "email" as const };
  const empty = { byExact: new Map(), byTemplate: new Map() };
  const outcomes = (text: string, index = empty) => planImport(text, scope, index).map((o) => (o.result === "import" ? "import" : o.reason));

  it("imports complete, clean sentences", () => {
    expect(outcomes("Check your rate in minutes. Funds as soon as the next business day.")).toEqual(["import", "import"]);
  });
  it("skips anything a rule flags, even if it was approved in the past", () => {
    expect(outcomes("Guaranteed approval for everyone. Check your rate in minutes.")).toEqual([expect.stringMatching(/Flagged by a rule/), "import"]);
  });
  it("skips fragments and footnoted sentences", () => {
    expect(outcomes("Rates as low as 8.99% APR*.\nFast funding")).toEqual([expect.stringMatching(/footnote/), expect.stringMatching(/complete sentence/)]);
  });
  it("skips sentences already in the library, and duplicates within the import", () => {
    const s = "Check your rate in minutes.";
    const { exactHash, templateHash } = hashClaim(s, { product: "personal_loan", channelGroup: "email" });
    const index = { byExact: new Map([[exactHash, { id: 1, exampleText: s }]]), byTemplate: new Map([[templateHash, { id: 1, exampleText: s }]]) };
    expect(outcomes(`${s} Apply online today.\nApply online today.`, index)).toEqual(["Already in the library", "import", "Already in the library"]);
  });
});

describe("planImport and revoked sentences (review fix)", () => {
  it("refuses to bring back a revoked sentence, with the reason", () => {
    const s = "Check your rate in minutes.";
    const { exactHash } = hashClaim(s, { product: "personal_loan", channelGroup: "email" });
    const out = planImport(s, { product: "personal_loan", channel: "email" }, { byExact: new Map(), byTemplate: new Map() }, new Map([[exactHash, "Misleading"]]));
    expect(out.map((o) => (o.result === "import" ? "import" : o.reason))).toEqual(["Revoked earlier: Misleading"]);
  });
});
