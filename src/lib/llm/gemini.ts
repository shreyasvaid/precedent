// Gemini provider. Only this file knows about the SDK.
import { GoogleGenAI, ThinkingLevel } from "@google/genai";
import { LLM_OUTPUT_JSON_SCHEMA } from "./schema";

let client: GoogleGenAI | undefined;

export async function callGemini(model: string, system: string, user: string, timeoutMs: number): Promise<string> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error("GEMINI_API_KEY is not set");
  client ??= new GoogleGenAI({ apiKey });
  const response = await client.models.generateContent({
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
