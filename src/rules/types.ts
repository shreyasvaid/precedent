import type { Channel, Product, SubmitterType } from "@/config/products";

export type Severity = "blocker" | "major" | "minor";

export type RuleContext = {
  text: string; // original asset text; all offsets refer to this
  product: Product;
  channel: Channel;
  submitterType: SubmitterType;
};

export type RuleFinding = {
  ruleId: string;
  severity: Severity;
  // null span = document-level ("no unsubscribe link anywhere in the email")
  start: number | null;
  end: number | null;
  quote: string | null;
  explanation: string;
  suggestedFix: string;
};

export type Rule = {
  id: string;
  title: string;
  severity: Severity;
  source: string; // short citation label for the rule's basis, e.g. "Reg Z §1026.24(d)"
  description: string;
  appliesTo: (ctx: RuleContext) => boolean;
  check: (ctx: RuleContext) => RuleFinding[];
};
