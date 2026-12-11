import { afterEach, describe, expect, it } from "vitest";
import { effectiveAiStatus, STALE_RUN_MS } from "./assets";

const saved = { enabled: process.env.LLM_ENABLED, key: process.env.GEMINI_API_KEY };
afterEach(() => {
  process.env.LLM_ENABLED = saved.enabled;
  process.env.GEMINI_API_KEY = saved.key;
});
const on = () => {
  process.env.LLM_ENABLED = "true";
  process.env.GEMINI_API_KEY = "test-key";
};

describe("effectiveAiStatus", () => {
  it("no run means the AI pass was skipped", () => {
    expect(effectiveAiStatus(null)).toBe("skipped");
  });
  it("passes finished statuses through", () => {
    on();
    for (const s of ["ok", "unavailable", "skipped"] as const) expect(effectiveAiStatus({ llmStatus: s, startedAt: null })).toBe(s);
  });
  it("a pending or running run counts as skipped when the AI pass is off", () => {
    process.env.LLM_ENABLED = "false";
    expect(effectiveAiStatus({ llmStatus: "pending", startedAt: null })).toBe("skipped");
    expect(effectiveAiStatus({ llmStatus: "running", startedAt: new Date() })).toBe("skipped");
  });
  it("a run stuck in running becomes unavailable (retryable) after the stale limit", () => {
    on();
    expect(effectiveAiStatus({ llmStatus: "running", startedAt: new Date() })).toBe("running");
    expect(effectiveAiStatus({ llmStatus: "running", startedAt: new Date(Date.now() - STALE_RUN_MS - 1000) })).toBe("unavailable");
    expect(effectiveAiStatus({ llmStatus: "pending", startedAt: null })).toBe("pending");
  });
});
