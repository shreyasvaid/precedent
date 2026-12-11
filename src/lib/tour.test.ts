import { describe, expect, it } from "vitest";
import { tourDestination } from "./tour";

describe("tour redirect allow-list", () => {
  it("allows the role's own pages", () => {
    expect(tourDestination("/review/13", "reviewer")).toBe("/review/13");
    expect(tourDestination("/queue", "reviewer")).toBe("/queue");
    expect(tourDestination("/submit", "submitter")).toBe("/submit");
    expect(tourDestination("/inbox", "submitter")).toBe("/inbox");
  });
  it("refuses other sites, tricks and the other role's pages", () => {
    for (const bad of ["https://evil.example", "//evil.example", "/\\evil.example", "/review/13?x=1", "/review/13/../../x", "/queue#x", " /queue", "/api/demo/reset", ""]) {
      expect(tourDestination(bad, "reviewer")).toBeNull();
    }
    expect(tourDestination("/review/13", "submitter")).toBeNull();
    expect(tourDestination("/submit", "reviewer")).toBeNull();
    expect(tourDestination("/queue", "admin")).toBeNull();
    expect(tourDestination(null, "reviewer")).toBeNull();
  });
});
