import { channelRules } from "./channel";
import { hiddenText, prohibitedGuarantee } from "./content";
import { regzRules } from "./regz";
import type { Rule, RuleContext, RuleFinding } from "./types";

export type { RuleFinding } from "./types";

// Every rule reads the same original text. HIDDEN_TEXT is listed first because
// hidden text undermines every other check.
export const FIXED_RULES: Rule[] = [hiddenText, ...regzRules, prohibitedGuarantee, ...channelRules];

export const ENGINE_VERSION = "fixed-rules-1";

export function runFixedRules(ctx: RuleContext): RuleFinding[] {
  return FIXED_RULES.filter((rule) => rule.appliesTo(ctx)).flatMap((rule) => rule.check(ctx));
}
