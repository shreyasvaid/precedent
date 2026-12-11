// The ad copy with two layers of highlighting:
//  1. sentence shading: greyed if it matches an approved precedent, amber if
//     only the numbers changed, normal if new;
//  2. finding marks: underlined by severity, with a number linking to the list.
// The text is split at every span boundary so overlapping spans render correctly.
import { cx } from "./ui";

type ClaimSpan = {
  spanStart: number;
  spanEnd: number;
  match: "matched" | "numbers_changed" | "new";
  unchangedFromPrevious?: boolean; // same sentence as the last submitted version
};
type FindingSpan = { n: number; spanStart: number | null; spanEnd: number | null; severity: "blocker" | "major" | "minor"; reviewerStatus?: string };

const SEVERITY_RANK = { blocker: 3, major: 2, minor: 1 } as const;
const MARK = {
  blocker: "bg-red-100/70 underline decoration-red-600 decoration-2 underline-offset-2",
  major: "bg-amber-100/70 underline decoration-amber-500 decoration-2 underline-offset-2",
  minor: "underline decoration-slate-400 decoration-dotted underline-offset-2",
} as const;
const SHADE = {
  matched: "text-slate-500",
  numbers_changed: "bg-amber-50 text-slate-900 ring-1 ring-inset ring-amber-200",
  new: "text-slate-900",
  unchanged: "text-slate-600 italic",
} as const;

export function AssetText({ text, claims, findings }: { text: string; claims: ClaimSpan[]; findings: FindingSpan[] }) {
  // Clamp spans to the text and give zero-length ones a character, so every
  // finding number shows up somewhere in the text.
  const spanned = findings
    .filter(
      (f): f is FindingSpan & { spanStart: number; spanEnd: number } =>
        f.spanStart !== null && f.spanEnd !== null && f.reviewerStatus !== "dismissed",
    )
    .map((f) => {
      const start = Math.min(Math.max(f.spanStart, 0), text.length);
      let end = Math.min(Math.max(f.spanEnd, start), text.length);
      if (end === start) end = Math.min(start + 1, text.length);
      return { ...f, spanStart: end === start ? Math.max(start - 1, 0) : start, spanEnd: end };
    });
  const cuts = new Set<number>([0, text.length]);
  for (const c of claims) cuts.add(c.spanStart).add(c.spanEnd);
  for (const f of spanned) cuts.add(f.spanStart).add(f.spanEnd);
  const points = [...cuts].filter((p) => p >= 0 && p <= text.length).sort((a, b) => a - b);

  const pieces = [];
  for (let i = 0; i < points.length - 1; i++) {
    const [a, b] = [points[i], points[i + 1]];
    if (a === b) continue;
    const claim = claims.find((c) => c.spanStart <= a && a < c.spanEnd);
    const covering = spanned.filter((f) => f.spanStart <= a && b <= f.spanEnd);
    const top = covering.sort((x, y) => SEVERITY_RANK[y.severity] - SEVERITY_RANK[x.severity])[0];
    const endingHere = spanned.filter((f) => f.spanEnd === b).map((f) => f.n);
    pieces.push(
      <span
        key={a}
        className={cx(
          claim && SHADE[claim.match === "new" && claim.unchangedFromPrevious ? "unchanged" : claim.match],
          top && MARK[top.severity],
          top && "text-slate-900",
        )}
      >
        {claim && claim.spanStart === a && claim.match !== "new" && (
          <span className="sr-only">{claim.match === "matched" ? "(approved before) " : "(approved before, numbers changed) "}</span>
        )}
        {text.slice(a, b)}
        {endingHere.length > 0 && (
          <sup className="ml-0.5 select-none text-[10px] font-semibold text-slate-500">[{endingHere.join(",")}]</sup>
        )}
      </span>,
    );
  }
  return <div className="whitespace-pre-wrap text-[15px] leading-7">{pieces}</div>;
}

export function MatchLegend({
  total,
  needReview,
  unchanged = 0,
  previousVersionNo,
  approved = false,
}: {
  total: number;
  needReview: number;
  unchanged?: number;
  previousVersionNo?: number;
  approved?: boolean; // the version shown was approved: nothing left to review
}) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
      <span className="font-medium text-slate-800">
        {approved
          ? `${total} sentence${total === 1 ? "" : "s"}, approved`
          : `${needReview} of ${total} sentence${total === 1 ? "" : "s"} need${needReview === 1 && total === 1 ? "s" : ""} review`}
      </span>
      <span>
        <span className="text-slate-500">Grey</span> = approved before
      </span>
      <span>
        <span className="bg-amber-50 px-1 ring-1 ring-inset ring-amber-200">Amber box</span> = approved, numbers changed
      </span>
      <span>Black = new</span>
      {unchanged > 0 && previousVersionNo && (
        <span>
          <span className="italic text-slate-600">Italic</span> = new but unchanged since v{previousVersionNo} ({unchanged})
        </span>
      )}
    </div>
  );
}
