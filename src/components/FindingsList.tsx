import { FIXED_RULES } from "@/rules";
import { IMAGE_TEXT_MISMATCH } from "@/rules/image-text";
import { LLM_RULES } from "@/rules/llm-rules";
import type { ReactNode } from "react";
import { cx, SeverityBadge } from "./ui";

const RULE_TITLES = new Map<string, string>([...FIXED_RULES, ...LLM_RULES, IMAGE_TEXT_MISMATCH].map((r) => [r.id, r.title]));

// "High" / "Medium" reads better than a percentage next to "unverified".
const confidenceLabel = (c: number) => (c >= 0.85 ? "high confidence" : "medium confidence");

export type ListedFinding = {
  id: number;
  n: number;
  ruleId: string;
  source: "fixed" | "llm";
  severity: "blocker" | "major" | "minor";
  spanStart: number | null;
  quote: string | null;
  explanation: string;
  suggestedFix: string | null;
  reviewerStatus: "open" | "accepted" | "dismissed";
  dismissReason: string | null;
  confidence?: number | null;
};

export function FindingsList({
  findings,
  actions,
  showRuleIds = false,
}: {
  findings: ListedFinding[];
  actions?: (finding: ListedFinding) => ReactNode; // reviewer controls, rendered under each finding
  showRuleIds?: boolean; // rule ids help reviewers; marketers see the plain title
}) {
  if (findings.length === 0) {
    return <p className="text-sm text-slate-600">No findings from the checks listed below.</p>;
  }
  return (
    <ol className="space-y-3">
      {findings.map((f) => (
        <li key={f.id} className={cx("rounded-md border border-slate-200 bg-white p-3", f.reviewerStatus === "dismissed" && "opacity-60")}>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold text-slate-500">[{f.n}]</span>
            <SeverityBadge severity={f.severity} />
            <span className="text-sm font-medium text-slate-900">{RULE_TITLES.get(f.ruleId) ?? f.ruleId}</span>
            {showRuleIds && <span className="font-mono text-[11px] text-slate-500">{f.ruleId}</span>}
            {f.spanStart === null && <span className="text-xs text-slate-500">· whole asset</span>}
            {f.source === "llm" && (
              <span className="text-xs text-violet-700">
                · AI suggestion, unverified{typeof f.confidence === "number" ? ` (${confidenceLabel(f.confidence)})` : ""}
              </span>
            )}
            {f.reviewerStatus !== "open" && (
              <span className="text-xs font-medium capitalize text-slate-600">· {f.reviewerStatus}</span>
            )}
          </div>
          {f.quote && <p className="mt-1.5 text-sm text-slate-700">&ldquo;{f.quote}&rdquo;</p>}
          {/* Rendered as plain text, never HTML. */}
          <p className="mt-1 text-sm text-slate-600">{f.explanation}</p>
          {f.suggestedFix && (
            <p className="mt-1 text-sm text-teal-800">
              <span className="font-medium">Fix: </span>
              {f.suggestedFix}
            </p>
          )}
          {f.dismissReason && <p className="mt-1 text-xs text-slate-500">Dismissed: {f.dismissReason}</p>}
          {actions && <div className="mt-2 border-t border-slate-100 pt-2">{actions(f)}</div>}
        </li>
      ))}
    </ol>
  );
}

export function CheckedFor({ ai = false }: { ai?: boolean }) {
  return (
    <p className="text-xs leading-5 text-slate-600">
      <span className="font-medium text-slate-700">Checked for:</span> {FIXED_RULES.map((r) => r.title).join("; ")}.{" "}
      {ai && (
        <>
          <span className="font-medium text-slate-700">AI suggestions (a human decides):</span>{" "}
          {LLM_RULES.map((r) => r.title.toLowerCase()).join("; ")}.{" "}
        </>
      )}
      <span className="font-medium text-slate-700">Not checked automatically:</span> image layout and visuals, how
      conspicuous disclosures are, and the overall impression, which the reviewer judges. These rules are a simplified,
      representative set for this demo, not legal advice.
    </p>
  );
}
