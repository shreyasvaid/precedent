import type { Metadata } from "next";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/PageSkeleton";
import Link from "next/link";
import { AssetMeta, button, cx, RiskLabel, timeAgo } from "@/components/ui";
import { approveFastLane } from "@/app/actions";
import { slaState } from "@/lib/sla";
import { desc, eq } from "drizzle-orm";
import { getDb } from "@/db/client";
import { assets, auditEvents } from "@/db/schema";
import { parseId } from "@/lib/ids";
import { listQueue, queueMetrics } from "@/lib/queue";
import { requireUser } from "@/lib/session";

function pct(value: number | null) {
  return value === null ? "—" : `${Math.round(value * 100)}%`;
}

async function QueueContent({ searchParams }: PageProps<"/queue">) {
  const me = await requireUser("reviewer");
  const [items, metrics, params, seededRows] = await Promise.all([
    listQueue(),
    queueMetrics(),
    searchParams,
    getDb().select({ at: auditEvents.createdAt }).from(auditEvents).where(eq(auditEvents.type, "demo_seeded")).orderBy(desc(auditEvents.id)).limit(1),
  ]);
  // The metrics include seeded history when the demo was loaded.
  const seeded = seededRows[0]?.at ?? null;
  // Only a numeric id is ever shown, so a crafted link can't put text on the page.
  const decidedId = parseId(params.decided);
  // Name the asset (by its title) rather than an id, and only for a real asset.
  const [decided] = decidedId ? await getDb().select({ id: assets.id, title: assets.title }).from(assets).where(eq(assets.id, decidedId)) : [];

  const count = (v: unknown) => {
    const n = typeof v === "string" && /^\d{1,3}$/.test(v) ? Number(v) : null;
    return n;
  };
  const batch = { approved: count(params.batchApproved), skipped: count(params.batchSkipped) };
  // Fast lane items this reviewer can approve in one go: not their own work and
  // not claimed by someone else. The server re-checks all of it.
  const fastLane = items.filter((a) => a.fastLane && a.submitterId !== me.id && (!a.claimedBy || a.claimedBy === me.id));
  const now = new Date();
  const stats = [
    {
      label: "Sentences not needing close review",
      value: pct(metrics.matchedShare),
      hint: "matched an earlier approval, last 30 days",
    },
    { label: "First-pass approval rate", value: pct(metrics.firstPass), hint: `of ${metrics.decided} decided assets` },
    {
      label: "Median time to decision",
      value: metrics.medianMinutes === null ? "—" : metrics.medianMinutes < 1 ? "<1 min" : `${Math.round(metrics.medianMinutes)} min`,
      hint: "from opening an item to deciding",
    },
  ];

  return (
    <main className="mx-auto max-w-6xl px-6 py-8">
      <h1 className="text-lg font-semibold">
        Review queue <span className="font-normal text-slate-600">({items.length} waiting)</span>
      </h1>
      {decided && (
        <p className="mt-3 rounded-md bg-emerald-50 p-2 text-sm text-emerald-900">
          Decision recorded for &ldquo;{decided.title}&rdquo;. The submitter can see it now.
        </p>
      )}

      {batch.approved !== null && (
        <p className="mt-3 rounded-md bg-emerald-50 p-2 text-sm text-emerald-900" role="status">
          Approved {batch.approved} Fast lane item{batch.approved === 1 ? "" : "s"}.
          {batch.skipped ? ` ${batch.skipped} skipped: no longer Fast lane, claimed by someone else, or still being checked.` : ""}
        </p>
      )}
      {seeded && (
        <p className="mt-2 text-xs text-slate-600">
          Includes demo data: fictional assets with backdated history, loaded {timeAgo(seeded)}.
        </p>
      )}
      <div className="mt-4 grid gap-3 sm:grid-cols-3">
        {stats.map((s) => (
          <div key={s.label} className="rounded-md border border-slate-200 bg-white p-3">
            <div className="text-xs text-slate-500">{s.label}</div>
            <div className="mt-1 text-2xl font-semibold tabular-nums">{s.value}</div>
            <div className="text-xs text-slate-400">{s.hint}</div>
          </div>
        ))}
      </div>

      {fastLane.length > 0 && (
        <form action={approveFastLane} className="mt-6 rounded-md border border-teal-200 bg-teal-50/60 p-3">
          <h2 className="text-sm font-semibold text-teal-900">
            Fast lane: {fastLane.length} exact resend{fastLane.length === 1 ? "" : "s"} of approved ads
          </h2>
          <p className="mt-0.5 text-xs text-teal-900/80">
            Same sentences in the same order as a version a reviewer already approved, with no findings. Each one is
            re-checked when you approve.
          </p>
          <ul className="mt-2 space-y-1 text-sm">
            {fastLane.map((a) => (
              <li key={a.id}>
                <label className="flex items-center gap-2">
                  <input type="checkbox" name="assetId" value={a.id} defaultChecked />
                  <span>{a.title}</span>
                  <Link href={`/review/${a.id}`} className="text-xs text-teal-700 hover:underline">
                    open
                  </Link>
                </label>
              </li>
            ))}
          </ul>
          <button className={cx(button.primary, "mt-2")}>Approve selected</button>
        </form>
      )}
      {items.length === 0 ? (
        <p className="mt-6 text-sm text-slate-600">Nothing waiting for review.</p>
      ) : (
        <table className="mt-6 w-full overflow-hidden rounded-md border border-slate-200 bg-white text-sm">
          <thead className="bg-slate-50 text-left text-xs text-slate-500">
            <tr>
              <th className="px-3 py-2 font-medium">Risk</th>
              <th className="px-3 py-2 font-medium">Asset</th>
              <th className="px-3 py-2 font-medium">Needs review</th>
              <th className="px-3 py-2 font-medium">Open findings</th>
              <th className="px-3 py-2 font-medium">Due</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {items.map((a) => (
              <tr key={a.id} className="hover:bg-slate-50">
                <td className="px-3 py-2 align-top">
                  <RiskLabel risk={a.riskLevel} />
                  {a.fastLane && (
                    <div className="mt-1">
                      <span className="rounded bg-teal-50 px-1.5 py-0.5 text-[11px] font-medium text-teal-800 ring-1 ring-inset ring-teal-200">
                        Fast lane
                      </span>
                    </div>
                  )}
                </td>
                <td className="px-3 py-2 align-top">
                  <Link href={`/review/${a.id}`} className="font-medium text-slate-900 hover:underline">
                    {a.title}
                  </Link>
                  {a.versionNo > 1 && <span className="ml-2 text-xs text-slate-500">v{a.versionNo} · resubmitted</span>}
                  <div>
                    <AssetMeta product={a.product} channel={a.channel} partner={a.affiliatePartner} />
                    <span className="text-xs text-slate-500"> · {a.submitterName}</span>
                  </div>
                  {a.claimedByName && (
                    <div className="mt-0.5 text-xs text-violet-800">
                      {a.claimedBy === me.id ? "Claimed by you" : `${a.claimedByName} is reviewing`}
                    </div>
                  )}
                </td>
                <td className="px-3 py-2 align-top">
                  <div className="tabular-nums">
                    <span className="font-medium">{a.needReview}</span>
                    <span className="text-slate-500"> of {a.totalSentences} sentences</span>
                  </div>
                  <div className="mt-1 h-1.5 w-28 overflow-hidden rounded bg-slate-200">
                    <div
                      className="h-full bg-teal-600"
                      style={{ width: `${a.totalSentences ? (a.needReview / a.totalSentences) * 100 : 0}%` }}
                    />
                  </div>
                </td>
                <td className={cx("px-3 py-2 align-top tabular-nums", a.openBlockers ? "text-red-700" : "text-slate-600")}>
                  {a.openFindings}
                  {a.openBlockers > 0 && ` (${a.openBlockers} blocker${a.openBlockers > 1 ? "s" : ""})`}
                </td>
                <td className="px-3 py-2 align-top">
                  {(() => {
                    const sla = slaState(a.dueAt, now);
                    return (
                      <span
                        className={cx(
                          "rounded px-1.5 py-0.5 text-xs font-medium ring-1 ring-inset",
                          sla.tone === "overdue" && "bg-red-50 text-red-800 ring-red-200",
                          sla.tone === "soon" && "bg-amber-50 text-amber-900 ring-amber-200",
                          sla.tone === "ok" && "bg-slate-50 text-slate-700 ring-slate-200",
                        )}
                      >
                        {sla.label}
                      </span>
                    );
                  })()}
                  <div className="mt-1 text-xs text-slate-500">
                    {a.launchDate ? `Launches ${a.launchDate} · ` : ""}waiting {timeAgo(a.submittedAt).replace(/ ago$/, "")}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </main>
  );
}

export const metadata: Metadata = { title: "Review queue · Precedent" };

// The page itself renders instantly with a placeholder; its data-reading part
// streams in behind a Suspense boundary close to the data (Next 16 instant
// navigations: a client navigation shows the fallback at once).
export default function QueuePage(props: PageProps<"/queue">) {
  return (
    <Suspense fallback={<PageSkeleton title="Review queue" />}>
      <QueueContent {...props} />
    </Suspense>
  );
}
