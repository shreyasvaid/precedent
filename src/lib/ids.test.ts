import { describe, expect, it } from "vitest";
import { parseId } from "./ids";

describe("parseId", () => {
  it("accepts positive int4 ids", () => {
    expect(parseId("1")).toBe(1);
    expect(parseId("2147483647")).toBe(2147483647);
  });
  it.each(["abc", "1.5", "0", "-1", "1e3", " 1", "2147483648", "99999999999999999999", ""])("rejects %j", (v) => {
    expect(parseId(v)).toBeNull();
  });
  it("rejects non-strings", () => {
    expect(parseId(null)).toBeNull();
    expect(parseId(5)).toBeNull();
  });
});
