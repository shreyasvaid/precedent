// Decision rules for reviewers, kept pure so they're unit-tested.

export const DISMISS_REASONS = [
  "Not a violation",
  "Disclosed elsewhere in asset",
  "Acceptable per policy",
  "Other",
] as const;

// Errors are passed in the URL as a code and mapped to fixed text, so a crafted
// link can't make the app display arbitrary messages.
export const REVIEW_ERRORS = {
  sod: "You submitted this asset, so someone else has to review it.",
  "not-in-review": "Only assets in review can be decided.",
  "not-submitted": "The latest version hasn't been submitted.",
  "open-findings": "Some findings are still open: accept or dismiss each one before approving.",
  "accepted-findings": "There are accepted findings: request changes instead of approving.",
  "needs-note": "Accept at least one finding or write a note so the submitter knows what to change.",
  "stale-version": "The submitter sent a newer version while you were reviewing. Review the latest version.",
  "dismiss-reason": "Pick a reason to dismiss a finding.",
  "revoke-reason": "Give a reason for revoking the precedent.",
  "not-reviewable": "That finding isn't on a version currently in review.",
  "ai-running": "The AI review hasn't finished yet. Wait a few seconds, or retry it if it's stuck.",
  "other-note": "Add a short note when the dismiss reason is \"Other\".",
  "claimed-by-other": "Another reviewer is working on this item. Take it over first if you need to decide it.",
  "not-claimable": "Only items waiting in the queue can be claimed.",
  "matches-changed":
    "The sentences matched to earlier approvals changed while you were reviewing (a precedent was revoked or added). Review the page again before deciding.",
} as const;

export type ReviewErrorCode = keyof typeof REVIEW_ERRORS;
export type Blocker = { code: ReviewErrorCode; message: string };

export function reviewErrorMessage(code: unknown): string | null {
  // hasOwn, not `in`: "toString" and friends are on every object's prototype.
  return typeof code === "string" && Object.hasOwn(REVIEW_ERRORS, code) ? REVIEW_ERRORS[code as ReviewErrorCode] : null;
}

type GateFinding = { reviewerStatus: "open" | "accepted" | "dismissed"; severity: string };

// Why this reviewer can't approve this version right now (empty = can approve).
export function approvalBlockers(input: {
  reviewerId: number;
  submitterId: number;
  status: string;
  versionSubmitted: boolean;
  findings: GateFinding[];
  // The AI pass can add findings; approving before it finishes would skip them.
  aiStatus?: "pending" | "running" | "ok" | "unavailable" | "skipped";
}): Blocker[] {
  const reasons: Blocker[] = [];
  // Separation of duties: nobody approves their own work.
  if (input.reviewerId === input.submitterId) reasons.push({ code: "sod", message: REVIEW_ERRORS.sod });
  if (input.status !== "in_review") reasons.push({ code: "not-in-review", message: REVIEW_ERRORS["not-in-review"] });
  if (!input.versionSubmitted) reasons.push({ code: "not-submitted", message: REVIEW_ERRORS["not-submitted"] });
  const open = input.findings.filter((f) => f.reviewerStatus === "open").length;
  const accepted = input.findings.filter((f) => f.reviewerStatus === "accepted").length;
  if (open) reasons.push({ code: "open-findings", message: `${open} finding${open > 1 ? "s" : ""} still open: accept or dismiss each one.` });
  if (accepted) {
    reasons.push({ code: "accepted-findings", message: `${accepted} accepted finding${accepted > 1 ? "s" : ""}: request changes instead.` });
  }
  if (input.aiStatus === "pending" || input.aiStatus === "running") reasons.push({ code: "ai-running", message: REVIEW_ERRORS["ai-running"] });
  return reasons;
}

export function requestChangesBlockers(input: {
  reviewerId: number;
  submitterId: number;
  status: string;
  note: string;
  acceptedFindings: number;
}): Blocker[] {
  const reasons: Blocker[] = [];
  if (input.reviewerId === input.submitterId) reasons.push({ code: "sod", message: REVIEW_ERRORS.sod });
  if (input.status !== "in_review") reasons.push({ code: "not-in-review", message: REVIEW_ERRORS["not-in-review"] });
  if (!input.note.trim() && input.acceptedFindings === 0) reasons.push({ code: "needs-note", message: REVIEW_ERRORS["needs-note"] });
  return reasons;
}

// Sentences that are byte-identical (after normalization) to one in the previous
// submitted version: the reviewer already read them last round.
export function unchangedSince(current: { exactHash: string }[], previous: { exactHash: string }[]): Set<string> {
  const before = new Set(previous.map((c) => c.exactHash));
  return new Set(current.filter((c) => before.has(c.exactHash)).map((c) => c.exactHash));
}

// On a resubmission: which findings the reviewer accepted last round still
// fire on the new version. A finding counts as still present if the same rule
// fires on the same quoted text (or, for whole-asset findings, the same rule
// fires anywhere); otherwise the submitter fixed it.
type Requested = { id: number; ruleId: string; quote: string | null; explanation: string };
export function resolvedSincePrevious<T extends Requested>(
  requested: T[],
  current: { ruleId: string; quote: string | null }[],
): (T & { resolved: boolean })[] {
  return requested.map((r) => ({
    ...r,
    resolved: !current.some((c) => c.ruleId === r.ruleId && (r.quote === null || c.quote === r.quote)),
  }));
}

