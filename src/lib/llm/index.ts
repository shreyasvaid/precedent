// judge(): the single entry point for the AI pass. Returns validated, raw model
// findings (anchoring happens in the caller, which has the text and sentences).
// Never throws: any failure comes back as status "unavailable" with a reason,
// so the fixed-rule findings always still show.
import { createHash } from "node:crypto";
import { eq } from "drizzle-orm";
import { getDb } from "@/db/client";
import { llmCache } from "@/db/schema";
import { callGemini } from "./gemini";
import { buildUserMessage, PROMPT_VERSION, SYSTEM_PROMPT, type PromptInput } from "./prompt";
import { LlmOutputSchema, type LlmFinding } from "./schema";

export type JudgeError = "timeout" | "invalid_response" | "provider_error";
export type JudgeResult =
  | { status: "ok"; findings: LlmFinding[]; model: string; cached: boolean; latencyMs: number }
  | { status: "unavailable"; error: JudgeError; model: string; latencyMs: number };

export function llmEnabled(): boolean {
  return process.env.LLM_ENABLED !== "false" && Boolean(process.env.GEMINI_API_KEY);
}

export function llmModel(): string {
  return process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
}

export async function judge(input: PromptInput): Promise<JudgeResult> {
  const model = llmModel();
  const user = buildUserMessage(input);
  // Cache on the exact prompt and model: the same check never pays twice.
  const key = createHash("sha256").update(JSON.stringify([model, PROMPT_VERSION, SYSTEM_PROMPT, user])).digest("hex");
  const started = Date.now();
  const db = getDb();

  const [hit] = await db.select().from(llmCache).where(eq(llmCache.key, key));
  if (hit) {
    const parsed = LlmOutputSchema.safeParse(hit.response);
    if (parsed.success) return { status: "ok", findings: parsed.data.findings, model, cached: true, latencyMs: Date.now() - started };
  }

  const timeoutMs = Number(process.env.LLM_TIMEOUT_MS ?? 10000);
  let lastError: JudgeError = "provider_error";
  // One retry, for a timeout or an answer that doesn't match the schema.
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const raw = await callGemini(model, SYSTEM_PROMPT, user, timeoutMs);
      const parsed = LlmOutputSchema.safeParse(JSON.parse(raw));
      if (!parsed.success) {
        lastError = "invalid_response";
        continue;
      }
      await db.insert(llmCache).values({ key, response: parsed.data }).onConflictDoNothing();
      return { status: "ok", findings: parsed.data.findings, model, cached: false, latencyMs: Date.now() - started };
    } catch (err) {
      const name = (err as Error)?.name ?? "";
      lastError = name === "TimeoutError" || name === "AbortError" ? "timeout" : err instanceof SyntaxError ? "invalid_response" : "provider_error";
      // Rate-limit and auth errors won't fix themselves on an immediate retry.
      if (lastError === "provider_error") break;
    }
  }
  // Log the category only: provider messages can echo request details.
  console.error(`AI pass unavailable: ${lastError} (model ${model})`);
  return { status: "unavailable", error: lastError, model, latencyMs: Date.now() - started };
}

export { PROMPT_VERSION };
