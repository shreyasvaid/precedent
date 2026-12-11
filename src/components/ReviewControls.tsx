// Reviewer controls as plain server-rendered forms: they work without JavaScript.
import { revokePrecedent, setFindingStatus } from "@/app/actions";
import { DISMISS_REASONS } from "@/lib/review";
import type { ListedFinding } from "./FindingsList";
import { button, input } from "./ui";

const small = "rounded border px-2 py-0.5 text-xs font-medium";

export function FindingControls({ finding }: { finding: ListedFinding }) {
  if (finding.reviewerStatus !== "open") {
    return (
      <form action={setFindingStatus}>
        <input type="hidden" name="findingId" value={finding.id} />
        <input type="hidden" name="status" value="open" />
        <button className={`${small} border-slate-300 text-slate-700 hover:bg-slate-50`}>Reopen</button>
      </form>
    );
  }
  return (
    <div className="flex flex-wrap items-start gap-2">
      <form action={setFindingStatus}>
        <input type="hidden" name="findingId" value={finding.id} />
        <input type="hidden" name="status" value="accepted" />
        <button className={`${small} border-red-300 bg-red-50 text-red-800 hover:bg-red-100`}>Accept</button>
      </form>
      <form action={setFindingStatus} className="flex flex-wrap items-center gap-1">
        <input type="hidden" name="findingId" value={finding.id} />
        <input type="hidden" name="status" value="dismissed" />
        <select name="reason" required defaultValue="" className="rounded border border-slate-300 px-1 py-0.5 text-xs" aria-label="Dismiss reason">
          <option value="" disabled>
            Dismiss because…
          </option>
          {DISMISS_REASONS.map((r) => (
            <option key={r} value={r}>
              {r}
            </option>
          ))}
        </select>
        <input
          name="reasonNote"
          placeholder="note (needed for Other)"
          aria-label="Dismiss note (needed when the reason is Other)"
          className="w-36 rounded border border-slate-300 px-1 py-0.5 text-xs"
          maxLength={300}
        />
        <button className={`${small} border-slate-300 text-slate-700 hover:bg-slate-50`}>Dismiss</button>
      </form>
    </div>
  );
}

export function RevokeForm({ precedentId, assetId, from }: { precedentId: number; assetId?: number; from?: "precedents" }) {
  return (
    <details className="mt-1">
      <summary className="cursor-pointer text-xs text-slate-600 hover:text-slate-800">Revoke this precedent</summary>
      <p className="mt-1 text-xs text-slate-600">
        The sentence stops counting as approved everywhere: assets in progress that reuse it go back to needing review.
      </p>
      <form action={revokePrecedent} className="mt-1 flex gap-1">
        <input type="hidden" name="precedentId" value={precedentId} />
        {assetId && <input type="hidden" name="assetId" value={assetId} />}
        {from && <input type="hidden" name="from" value={from} />}
        <input name="reason" required maxLength={300} placeholder="Why? (logged)" aria-label="Reason for revoking (logged)" className={`${input} py-0.5 text-xs`} />
        <button className={`${button.secondary} py-0.5 text-xs`}>Revoke</button>
      </form>
    </details>
  );
}
