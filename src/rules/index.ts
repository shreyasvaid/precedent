import { channelRules } from "./channel";
import { contentRules, hiddenText } from "./content";
import { regzRules } from "./regz";
import type { Rule, RuleContext, RuleFinding } from "./types";

export type { Rule, RuleContext, RuleFinding, Severity } from "./types";

// HIDDEN_TEXT first: it must see the raw text before anything else touches it.
export const FIXED_RULES: Rule[] = [
  hiddenText,
  ...regzRules,
  ...contentRules.filter((r) => r !== hiddenText),
  ...channelRules,
];

export const ENGINE_VERSION = "fixed-rules-1";

export function runFixedRules(ctx: RuleContext): RuleFinding[] {
  return FIXED_RULES.filter((rule) => rule.appliesTo(ctx)).flatMap((rule) => rule.check(ctx));
}
