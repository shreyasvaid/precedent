// judge(): the single entry point for the AI pass. Returns validated, raw model
// findings (anchoring happens in the caller, which has the text and sentences).
// Never throws: any failure comes back as status "unavailable" with a reason,
// so the fixed-rule findings always still show.
import { createHash } from "node:crypto";
import { eq } from "drizzle-orm";
import { getDb } from "@/db/client";
import { llmCache } from "@/db/schema";
import { callGemini, errorKind, isTransient } from "./gemini";

const RETRY_PAUSE_MS = 800;
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
import { buildUserMessage, PROMPT_VERSION, SYSTEM_PROMPT, type PromptInput } from "./prompt";
import { LlmOutputSchema, type LlmFinding } from "./schema";

export type JudgeError = "timeout" | "invalid_response" | "provider_error" | "rate_limited" | "budget_exhausted";
export type JudgeResult =
  | { status: "ok"; findings: LlmFinding[]; model: string; cached: boolean; latencyMs: number }
  | { status: "unavailable"; error: JudgeError; model: string; latencyMs: number };

export function llmEnabled(): boolean {
  return process.env.LLM_ENABLED !== "false" && Boolean(process.env.GEMINI_API_KEY);
}

export function llmModel(): string {
  return process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
}

// beforeCall runs only when the answer isn't cached (rate limits and budgets
// belong there, so re-checking unchanged copy never counts against them).
export async function judge(
  input: PromptInput,
  beforeCall?: () => Promise<{ ok: true } | { ok: false; reason: "rate_limited" | "budget_exhausted" }>,
  // The eval turns the cache off to measure run-to-run variance (and so it never
  // touches a database).
  options: { cache?: boolean } = {},
): Promise<JudgeResult> {
  const useCache = options.cache ?? true;
  const model = llmModel();
  const user = buildUserMessage(input);
  // Cache on the exact prompt and model: the same check never pays twice.
  const key = createHash("sha256").update(JSON.stringify([model, PROMPT_VERSION, SYSTEM_PROMPT, user])).digest("hex");
  const started = Date.now();
  const db = useCache ? getDb() : null;

  const [hit] = db ? await db.select().from(llmCache).where(eq(llmCache.key, key)) : [];
  if (hit) {
    const parsed = LlmOutputSchema.safeParse(hit.response);
    if (parsed.success) return { status: "ok", findings: parsed.data.findings, model, cached: true, latencyMs: Date.now() - started };
  }

  if (beforeCall) {
    const allowed = await beforeCall();
    if (!allowed.ok) return { status: "unavailable", error: allowed.reason, model, latencyMs: Date.now() - started };
  }
  const timeoutMs = Number(process.env.LLM_TIMEOUT_MS ?? 10000);
  let lastError: JudgeError = "provider_error";
  let lastStatus: number | undefined;
  // One retry, for a timeout, an answer that doesn't match the schema, or the
  // provider being briefly overloaded (HTTP 5xx, after a short pause).
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const raw = await callGemini(model, SYSTEM_PROMPT, user, timeoutMs);
      const parsed = LlmOutputSchema.safeParse(JSON.parse(raw));
      if (!parsed.success) {
        lastError = "invalid_response";
        continue;
      }
      if (db) await db.insert(llmCache).values({ key, response: parsed.data }).onConflictDoNothing();
      return { status: "ok", findings: parsed.data.findings, model, cached: false, latencyMs: Date.now() - started };
    } catch (err) {
      lastError = errorKind(err);
      lastStatus = (err as { status?: number })?.status;
      if (isTransient(err)) {
        await pause(RETRY_PAUSE_MS);
        continue;
      }
      // Quota, auth and other provider errors won't fix themselves on a retry.
      if (lastError === "provider_error" || lastError === "rate_limited") break;
    }
  }
  // Log the category and HTTP status only: provider messages can echo request details.
  console.error(`AI pass unavailable: ${lastError}${lastStatus ? ` (HTTP ${lastStatus})` : ""} (model ${model})`);
  return { status: "unavailable", error: lastError, model, latencyMs: Date.now() - started };
}
