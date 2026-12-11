// The only shape the AI may answer with. There is deliberately no "approved" or
// "verdict" field: nothing the model returns can approve an asset.
import { z } from "zod";
import { LLM_RULE_IDS } from "@/rules/llm-rules";

export const LlmFindingSchema = z.object({
  ruleId: z.enum(LLM_RULE_IDS),
  quote: z.string().min(1).max(500),
  explanation: z.string().min(1).max(600),
  suggestedFix: z.string().max(600),
  confidence: z.number().min(0).max(1),
});

export const LlmOutputSchema = z.object({ findings: z.array(LlmFindingSchema).max(20) });

export type LlmFinding = z.infer<typeof LlmFindingSchema>;
export type LlmOutput = z.infer<typeof LlmOutputSchema>;

// JSON Schema handed to the model for structured output.
export const LLM_OUTPUT_JSON_SCHEMA = z.toJSONSchema(LlmOutputSchema);
