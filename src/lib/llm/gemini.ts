// Gemini provider. Only this file knows about the SDK.
import { GoogleGenAI, ThinkingLevel } from "@google/genai";
import { LLM_OUTPUT_JSON_SCHEMA } from "./schema";

let client: GoogleGenAI | undefined;

function getClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error("GEMINI_API_KEY is not set");
  client ??= new GoogleGenAI({ apiKey });
  return client;
}

// The provider was briefly unavailable or overloaded (HTTP 5xx): worth one retry.
export function isTransient(err: unknown): boolean {
  const status = (err as { status?: number })?.status;
  return typeof status === "number" && status >= 500;
}

// Sorts a failed call into the three reasons shown to users.
export function errorKind(err: unknown): "timeout" | "invalid_response" | "provider_error" | "rate_limited" {
  const name = (err as Error)?.name ?? "";
  if (name === "TimeoutError" || name === "AbortError") return "timeout";
  if (err instanceof SyntaxError) return "invalid_response"; // the answer wasn't JSON
  // The provider's own quota (HTTP 429), e.g. the free tier's requests per minute.
  if ((err as { status?: number })?.status === 429) return "rate_limited";
  return "provider_error";
}

export async function callGemini(model: string, system: string, user: string, timeoutMs: number): Promise<string> {
  const response = await getClient().models.generateContent({
    model,
    contents: user,
    config: {
      systemInstruction: system,
      temperature: 0,
      responseMimeType: "application/json",
      responseJsonSchema: LLM_OUTPUT_JSON_SCHEMA,
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      maxOutputTokens: 4000,
      abortSignal: AbortSignal.timeout(timeoutMs),
    },
  });
  return response.text ?? "";
}

// One image plus an instruction, JSON output constrained to a schema.
export async function callGeminiWithImage(
  model: string,
  instruction: string,
  image: Buffer,
  mime: string,
  jsonSchema: unknown,
  timeoutMs: number,
): Promise<string> {
  const response = await getClient().models.generateContent({
    model,
    contents: [{ role: "user", parts: [{ inlineData: { mimeType: mime, data: image.toString("base64") } }, { text: instruction }] }],
    config: {
      temperature: 0,
      responseMimeType: "application/json",
      responseJsonSchema: jsonSchema,
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      maxOutputTokens: 4000,
      abortSignal: AbortSignal.timeout(timeoutMs),
    },
  });
  return response.text ?? "";
}
