"use client";

// Shows the AI pass's state and, if it hasn't run yet, starts it. The fixed-rule
// results are already on the page; this only ever adds findings, which a human
// then accepts or dismisses. Rendered with key={runId}, so each new check run
// (e.g. after an edit) gets a fresh component that starts its own pass.
import { useRouter } from "next/navigation";
import { useEffect, useRef, useTransition } from "react";
import { runAiCheck } from "@/app/actions";
import { button, cx } from "./ui";

const ERRORS: Record<string, string> = {
  timeout: "The AI check timed out.",
  rate_limited: "Too many AI checks right now. Try again in a minute.",
  budget_exhausted: "Today's AI budget is used up.",
  invalid_response: "The AI returned an answer that couldn't be used.",
  provider_error: "The AI service is unavailable.",
};

const POLL_MS = 3000;

export function AiStatus({
  versionId,
  status,
  error,
  aiFindings,
  unanchoredDropped,
}: {
  versionId: number;
  status: "pending" | "running" | "ok" | "unavailable" | "skipped";
  error: string | null;
  aiFindings: number;
  unanchoredDropped: number;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const started = useRef(false);

  // Start the pass once for this run.
  useEffect(() => {
    if (status === "pending" && !started.current) {
      started.current = true;
      startTransition(async () => {
        await runAiCheck(versionId);
        router.refresh();
      });
    }
  }, [status, versionId, router]);

  // While someone else's request is running it (another tab, or the reviewer),
  // check back every few seconds.
  useEffect(() => {
    if (status !== "running") return;
    const timer = setInterval(() => router.refresh(), POLL_MS);
    return () => clearInterval(timer);
  }, [status, router]);

  const retry = () =>
    startTransition(async () => {
      await runAiCheck(versionId, true);
      router.refresh();
    });

  if (status === "skipped") {
    return <p className="text-xs text-slate-600">AI review is switched off for this check. Fixed-rule checks still ran.</p>;
  }
  if (status === "pending" || status === "running" || pending) {
    return (
      <p className="flex items-center gap-2 text-xs text-violet-800" role="status">
        <span className="h-2 w-2 animate-pulse rounded-full bg-violet-500" aria-hidden />
        AI review running. Fixed-rule findings are already shown; AI suggestions appear here in a few seconds.
      </p>
    );
  }
  if (status === "unavailable") {
    return (
      <div className="flex flex-wrap items-center gap-2 rounded-md bg-amber-50 p-2 text-xs text-amber-900" role="alert">
        <span>
          {ERRORS[error ?? ""] ?? "The AI check didn't finish."} Fixed-rule findings are shown; the reviewer judges overall impression.
        </span>
        <button onClick={retry} className={cx(button.secondary, "py-0.5 text-xs")}>
          Retry AI review
        </button>
      </div>
    );
  }
  return (
    <p className="text-xs text-violet-800" role="status">
      AI review done: {aiFindings} suggestion{aiFindings === 1 ? "" : "s"}. Like any finding, each one needs a reviewer to accept or
      dismiss it before approval.
      {unanchoredDropped > 0 && ` ${unanchoredDropped} discarded because the quoted text wasn't in the ad.`}
    </p>
  );
}
