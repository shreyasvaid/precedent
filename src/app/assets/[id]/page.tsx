import type { Metadata } from "next";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/PageSkeleton";
import { eq } from "drizzle-orm";
import { notFound } from "next/navigation";
import { submitForReview } from "@/app/actions";
import { AssetText, MatchLegend } from "@/components/AssetText";
import { AiStatus } from "@/components/AiStatus";
import { CheckedFor, FindingsList } from "@/components/FindingsList";
import { orderFindings } from "@/components/findings";
import { RecheckForm } from "@/components/RecheckForm";
import { AssetMeta, button, CreativeImage, cx, StatusBadge, timeAgo } from "@/components/ui";
import { getDb } from "@/db/client";
import { assets } from "@/db/schema";
import { effectiveAiStatus, getAssetDetail } from "@/lib/assets";
import { parseId } from "@/lib/ids";
import { requireUser } from "@/lib/session";

// The AI pass is triggered from this page as a server action; give it room.
export const maxDuration = 30;

async function AssetContent({ params }: PageProps<"/assets/[id]">) {
  const user = await requireUser("submitter");
  const assetId = parseId((await params).id);
  const detail = assetId ? await getAssetDetail(assetId) : null;
  // Submitters only ever see their own assets.
  if (!detail || detail.asset.submitterId !== user.id) notFound();
  const { asset, current, claims, decisions } = detail;

  // Viewing the asset clears the "New feedback" badge.
  if (asset.hasUpdateForSubmitter) {
    await getDb().update(assets).set({ hasUpdateForSubmitter: false }).where(eq(assets.id, asset.id));
  }

  const findings = orderFindings(detail.findings);
  const open = findings.filter((f) => f.reviewerStatus !== "dismissed");
  const blockers = open.filter((f) => f.severity === "blocker").length;
  const needReview = claims.filter((c) => c.match !== "matched").length;
  const editable = asset.status === "draft" || asset.status === "changes_requested";
  const canSubmit = editable && !current.submittedAt;
  const lastDecision = decisions[0];
  const maxChars = Number(process.env.MAX_CONTENT_CHARS ?? 8000);

  return (
    <main className="mx-auto max-w-6xl px-6 py-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-lg font-semibold">{asset.title}</h1>
            <StatusBadge status={asset.status} />
          </div>
          <div className="mt-0.5 flex gap-3">
            <AssetMeta product={asset.product} channel={asset.channel} partner={asset.affiliatePartner} />
            <span className="text-xs text-slate-500">
              v{current.versionNo} · {current.submittedAt ? `submitted ${timeAgo(current.submittedAt)}` : "not submitted yet"}
            </span>
          </div>
        </div>
        {canSubmit && (
          <form action={submitForReview} className="text-right">
            <input type="hidden" name="assetId" value={asset.id} />
            <button className={button.primary}>Submit for review</button>
            {blockers > 0 && (
              <p className="mt-1 max-w-xs text-xs text-slate-500">
                {blockers === 1 ? "1 blocker is" : `${blockers} blockers are`} still open. You can submit anyway; the reviewer will see{" "}
                {blockers === 1 ? "it" : "them"}.
              </p>
            )}
          </form>
        )}
      </div>

      {asset.status === "changes_requested" && lastDecision && (
        <div className="mt-4 rounded-md border border-amber-200 bg-amber-50 p-3 text-sm">
          <p className="font-medium text-amber-900">
            {lastDecision.reviewerName} requested changes {timeAgo(lastDecision.decision.createdAt)}
          </p>
          {lastDecision.decision.note && <p className="mt-1 text-amber-900">{lastDecision.decision.note}</p>}
          {detail.checklist.length > 0 && (
            <ul className="mt-2 space-y-1">
              {detail.checklist.map((f) => (
                <li key={f.id} className={cx("flex gap-2", f.resolved ? "text-emerald-800" : "text-amber-900")}>
                  <span aria-hidden>{f.resolved ? "☑" : "☐"}</span>
                  <span className="sr-only">{f.resolved ? "Fixed in your edit: " : "To fix: "}</span>
                  <span>
                    {f.quote ? <>&ldquo;{f.quote}&rdquo;: </> : null}
                    {f.explanation}
                  </span>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-2 text-xs text-amber-800">
            Edit the copy below and re-run the check. That creates a new version you can submit; the previous version can&apos;t
            be resubmitted unchanged.
          </p>
        </div>
      )}
      {asset.status === "in_review" && (
        <p className="mt-4 rounded-md bg-sky-50 p-3 text-sm text-sky-900">With compliance for review. You&apos;ll see the decision here.</p>
      )}
      {asset.status === "approved" && lastDecision && (
        <p className="mt-4 rounded-md bg-emerald-50 p-3 text-sm text-emerald-900">
          Approved by {lastDecision.reviewerName} {timeAgo(lastDecision.decision.createdAt)}. This approval covers v
          {current.versionNo} exactly; any edit needs a new review.
        </p>
      )}

      <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_380px]">
        <section className="space-y-3">
          {current.hasImage && <CreativeImage versionId={current.id} textSource={current.textSource} imageTextRead={current.hasImageText} />}
          <div className="rounded-md border border-slate-200 bg-white p-4">
            <MatchLegend total={claims.length} needReview={needReview} approved={asset.status === "approved"} />
            <div className="mt-3 border-t border-slate-100 pt-3">
              <AssetText text={current.contentText} claims={claims} findings={findings} />
            </div>
          </div>
          {editable && <RecheckForm key={current.id + current.contentText.length} assetId={asset.id} content={current.contentText} maxChars={maxChars} />}
        </section>
        <aside className="space-y-3">
          <h2 className="text-sm font-semibold">
            Findings <span className="font-normal text-slate-600">({open.length} to address)</span>
          </h2>
          {detail.aiRun && (
            <AiStatus
              key={detail.aiRun.id}
              versionId={current.id}
              status={effectiveAiStatus(detail.aiRun)}
              error={detail.aiRun.error}
              aiFindings={findings.filter((f) => f.source === "llm").length}
              unanchoredDropped={detail.aiRun.unanchoredDropped}
            />
          )}
          <FindingsList findings={findings} />
          <CheckedFor ai={effectiveAiStatus(detail.aiRun) === "ok"} />
        </aside>
      </div>
    </main>
  );
}

export const metadata: Metadata = { title: "Submission · Precedent" };

// The page itself renders instantly with a placeholder; its data-reading part
// streams in behind a Suspense boundary close to the data (Next 16 instant
// navigations: a client navigation shows the fallback at once).
export default function AssetPage(props: PageProps<"/assets/[id]">) {
  return (
    <Suspense fallback={<PageSkeleton title="Submission" />}>
      <AssetContent {...props} />
    </Suspense>
  );
}
