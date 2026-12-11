import { describe, expect, it } from "vitest";
import { decodeSession, encodeSession } from "./session-token";

describe("persona cookie", () => {
  it("round-trips a user id", () => {
    expect(decodeSession(encodeSession(3, "secret"), "secret")).toBe(3);
  });

  it("rejects an edited user id", () => {
    const [, sig] = encodeSession(3, "secret").split(".");
    expect(decodeSession(`4.${sig}`, "secret")).toBeNull();
  });

  it("rejects a cookie signed with another secret, and garbage", () => {
    expect(decodeSession(encodeSession(3, "other"), "secret")).toBeNull();
    expect(decodeSession("abc", "secret")).toBeNull();
    expect(decodeSession(undefined, "secret")).toBeNull();
  });

  it("rejects loosely-shaped cookies that carry a valid signature", () => {
    const good = encodeSession(3, "secret");
    const [, sig] = good.split(".");
    for (const bad of [`${good}zz`, `1e0.${sig}`, `${good}.x`, ` ${good}`, `03.${sig}x`]) {
      expect(decodeSession(bad, "secret")).toBeNull();
    }
  });
});
