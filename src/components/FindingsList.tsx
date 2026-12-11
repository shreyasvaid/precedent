import { FIXED_RULES } from "@/rules";
import { LLM_RULES } from "@/rules/llm-rules";
import type { ReactNode } from "react";
import { cx, SeverityBadge } from "./ui";

const RULE_TITLES = new Map<string, string>([...FIXED_RULES, ...LLM_RULES].map((r) => [r.id, r.title]));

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
}: {
  findings: ListedFinding[];
  actions?: (finding: ListedFinding) => ReactNode; // reviewer controls, rendered under each finding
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
            <span className="font-mono text-[11px] text-slate-400">{f.ruleId}</span>
            {f.spanStart === null && <span className="text-xs text-slate-500">· whole asset</span>}
            {f.source === "llm" && (
              <span className="text-xs text-violet-700">
                · AI suggestion, unverified{typeof f.confidence === "number" ? ` (${Math.round(f.confidence * 100)}% confidence)` : ""}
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
    <p className="text-xs leading-5 text-slate-500">
      <span className="font-medium text-slate-600">Checked for:</span> {FIXED_RULES.map((r) => r.title).join("; ")}.{" "}
      {ai && (
        <>
          <span className="font-medium text-slate-600">AI-assisted (advisory):</span> {LLM_RULES.map((r) => r.title.toLowerCase()).join("; ")}.{" "}
        </>
      )}
      <span className="font-medium text-slate-600">Not checked:</span> images, layout, how conspicuous disclosures are
      {ai ? "" : ", and overall impression"} (the reviewer judges these). These rules are a simplified, representative set
      for this demo, not legal advice.
    </p>
  );
}
