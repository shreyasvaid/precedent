import { describe, expect, it } from "vitest";
import { addBusinessDays, dueAt, parseLaunchDate, slaState } from "./sla";

const at = (s: string) => new Date(s);

describe("review deadlines", () => {
  it("counts business days, skipping weekends", () => {
    expect(addBusinessDays(at("2026-12-07T15:00:00Z"), 2).toISOString()).toBe("2026-12-09T15:00:00.000Z"); // Mon → Wed
    expect(addBusinessDays(at("2026-12-10T15:00:00Z"), 2).toISOString()).toBe("2026-12-14T15:00:00.000Z"); // Thu → Mon
    expect(addBusinessDays(at("2026-12-12T15:00:00Z"), 2).toISOString()).toBe("2026-12-15T15:00:00.000Z"); // Sat → Tue
  });
  it("a sooner launch date pulls the deadline in; a later one doesn't", () => {
    const submitted = at("2026-12-07T15:00:00Z");
    expect(dueAt(submitted, null).toISOString()).toBe("2026-12-09T15:00:00.000Z");
    expect(dueAt(submitted, "2026-12-08").toISOString()).toBe("2026-12-08T00:00:00.000Z");
    expect(dueAt(submitted, "2026-12-20").toISOString()).toBe("2026-12-09T15:00:00.000Z");
  });
  it("labels overdue, due soon and later", () => {
    const now = at("2026-12-10T12:00:00Z");
    expect(slaState(at("2026-12-10T09:00:00Z"), now)).toEqual({ tone: "overdue", label: "Overdue 3h" });
    expect(slaState(at("2026-12-10T17:00:00Z"), now)).toEqual({ tone: "soon", label: "Due in 5h" });
    expect(slaState(at("2026-12-13T12:00:00Z"), now)).toEqual({ tone: "ok", label: "Due in 3d" });
    expect(slaState(at("2026-12-10T12:20:00Z"), now).label).toBe("Due in <1h");
  });
  it("accepts only real dates from today to a year out", () => {
    const now = at("2026-12-10T12:00:00Z");
    expect(parseLaunchDate("", now)).toEqual({ ok: true, value: null });
    expect(parseLaunchDate("2026-12-10", now)).toEqual({ ok: true, value: "2026-12-10" });
    expect(parseLaunchDate("2027-03-01", now)).toEqual({ ok: true, value: "2027-03-01" });
    for (const bad of ["2026-12-09", "2028-01-01", "2026-02-30", "12/20/2026", "2026-12-1", "x"]) expect(parseLaunchDate(bad, now).ok).toBe(false);
  });
});
