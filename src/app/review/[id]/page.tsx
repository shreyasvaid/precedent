import type { Metadata } from "next";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/PageSkeleton";
import Link from "next/link";
import { notFound } from "next/navigation";
import { claimAsset, decide } from "@/app/actions";
import { slaState } from "@/lib/sla";
import { AssetText, MatchLegend } from "@/components/AssetText";
import { AiStatus } from "@/components/AiStatus";
import { effectiveAiStatus } from "@/lib/assets";
import { CheckedFor, FindingsList } from "@/components/FindingsList";
import { orderFindings } from "@/components/findings";
import { FindingControls, RevokeForm } from "@/components/ReviewControls";
import { AssetMeta, button, CreativeImage, cx, input, RiskLabel, StatusBadge, timeAgo } from "@/components/ui";
import { numberChanges, precedentEligibility } from "@/lib/claims";
import { overlaps } from "@/lib/preflight";
import { getReviewDetail } from "@/lib/queue";
import { parseId } from "@/lib/ids";
import { approvalBlockers, reviewErrorMessage } from "@/lib/review";
import { RecordView } from "@/components/RecordView";
import { requireUser } from "@/lib/session";

const dateFmt = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" });

// The AI pass is triggered from this page as a server action; give it room.
export const maxDuration = 30;

async function ReviewContent({ params, searchParams }: PageProps<"/review/[id]">) {
  const reviewer = await requireUser("reviewer");
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const assetId = parseId(id);
  const detail = assetId ? await getReviewDetail(assetId) : null;
  if (!detail) notFound();
  const { asset, submitter } = detail;

  if (!detail.current) {
    return (
      <main className="mx-auto max-w-6xl px-6 py-8">
        <p className="text-sm text-slate-600">This asset hasn&apos;t been submitted for review yet.</p>
      </main>
    );
  }
  const { current, previous, claims, decisions, assessment } = detail;
  const inReview = asset.status === "in_review";

  const findings = orderFindings(detail.findings);
  const needReview = claims.filter((c) => c.match !== "matched").length;
  const unchanged = claims.filter((c) => c.match !== "matched" && c.unchangedFromPrevious).length;
  const blockers = approvalBlockers({
    reviewerId: reviewer.id,
    submitterId: asset.submitterId,
    status: asset.status,
    versionSubmitted: Boolean(current.submittedAt),
    findings: detail.findings,
    aiStatus: effectiveAiStatus(detail.aiRun),
  });
  const hasHiddenText = detail.findings.some((f) => f.ruleId === "HIDDEN_TEXT");
  const candidates = claims
    .map((c, i) => ({ c, next: claims[i + 1]?.text ?? null }))
    .filter(({ c }) => c.match !== "matched")
    .map(({ c, next }) => ({
      claim: c,
      ...precedentEligibility({
        sentence: c.text,
        nextSentence: next,
        hasFinding: detail.findings.some((f) => overlaps({ start: f.spanStart, end: f.spanEnd }, { start: c.spanStart, end: c.spanEnd })),
        assetHasHiddenText: hasHiddenText,
      }),
    }));
  const lastChangesRequest = decisions.find((d) => d.decision.decision === "changes_requested");
  const error = reviewErrorMessage(query.error);

  return (
    <main className="mx-auto max-w-7xl px-6 py-8">
      {inReview && <RecordView kind="review-open" assetId={asset.id} versionId={current.id} />}
      <Link href="/queue" className="text-xs text-teal-700 hover:underline">
        ← Queue
      </Link>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <h1 className="text-lg font-semibold">{asset.title}</h1>
        <StatusBadge status={asset.status} />
        <RiskLabel risk={assessment.riskLevel} />
        {assessment.fastLane && (
          <span className="rounded bg-teal-50 px-1.5 py-0.5 text-[11px] font-medium text-teal-800 ring-1 ring-inset ring-teal-200">Fast lane</span>
        )}
      </div>
      <div className="mt-0.5 text-xs text-slate-500">
        <AssetMeta product={asset.product} channel={asset.channel} partner={asset.affiliatePartner} /> · submitted by{" "}
        {submitter.name} {timeAgo(current.submittedAt)} · v{current.versionNo}
        {previous && lastChangesRequest && (
          <>
            {" "}
            · resubmitted after {lastChangesRequest.reviewerName} requested changes
            {lastChangesRequest.decision.note ? `: “${lastChangesRequest.decision.note}”` : ""}
          </>
        )}
      </div>
      {assessment.fastLaneSource && (
        <p className="mt-3 rounded-md bg-teal-50 p-2 text-sm text-teal-900">
          Fast lane: an exact resend of{" "}
          <Link href={`/review/${assessment.fastLaneSource.assetId}`} className="font-medium underline">
            &ldquo;{assessment.fastLaneSource.title}&rdquo;
          </Link>
          , approved {dateFmt.format(assessment.fastLaneSource.decidedAt)}. Same sentences in the same order, no findings. It still needs
          your approval.
        </p>
      )}
      {error && (
        <p role="alert" className="mt-3 rounded-md bg-red-50 p-2 text-sm text-red-800">
          {error}
        </p>
      )}

      {inReview && (
        <div className="mt-3 flex flex-wrap items-center gap-3 rounded-md border border-slate-200 bg-white px-3 py-2 text-sm">
          {(() => {
            const sla = slaState(detail.dueAt);
            return (
              <span className={cx("font-medium", sla.tone === "overdue" ? "text-red-700" : sla.tone === "soon" ? "text-amber-800" : "text-slate-700")}>
                {sla.label}
                {asset.launchDate && <span className="font-normal text-slate-500"> · launches {asset.launchDate}</span>}
              </span>
            );
          })()}
          <span className="text-slate-300" aria-hidden>|</span>
          {asset.claimedBy === reviewer.id ? (
            <form action={claimAsset} className="flex items-center gap-2">
              <span className="text-violet-800">You&apos;re reviewing this; other reviewers see it as taken.</span>
              <input type="hidden" name="assetId" value={asset.id} />
              <input type="hidden" name="release" value="1" />
              <button className="text-xs text-slate-600 underline hover:text-slate-900">Release</button>
            </form>
          ) : asset.claimedBy ? (
            <form action={claimAsset} className="flex items-center gap-2">
              <span className="text-violet-800">{detail.claimedByName} is reviewing this {timeAgo(asset.claimedAt)}.</span>
              <input type="hidden" name="assetId" value={asset.id} />
              <button className={button.secondary}>Take over</button>
            </form>
          ) : (
            <form action={claimAsset} className="flex items-center gap-2">
              <span className="text-slate-600">Nobody is reviewing this yet.</span>
              <input type="hidden" name="assetId" value={asset.id} />
              <button className={button.secondary}>Claim</button>
            </form>
          )}
        </div>
      )}

      {inReview && previous && detail.requestedFixes.length > 0 && (
        <div className="mt-3 rounded-md border border-slate-200 bg-white px-3 py-2 text-sm">
          <h2 className="font-medium text-slate-900">
            Fixes you asked for in v{previous.versionNo}: {detail.requestedFixes.filter((f) => f.resolved).length} of{" "}
            {detail.requestedFixes.length} resolved in v{current.versionNo}
          </h2>
          <ul className="mt-1 space-y-0.5">
            {detail.requestedFixes.map((f) => (
              <li key={f.id} className={f.resolved ? "text-emerald-800" : "text-red-800"}>
                <span aria-hidden>{f.resolved ? "✓ " : "✗ "}</span>
                <span className="sr-only">{f.resolved ? "Resolved: " : "Still present: "}</span>
                {f.quote ? <>&ldquo;{f.quote}&rdquo;: </> : null}
                {f.explanation}
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="mt-5 grid gap-6 lg:grid-cols-[1fr_400px]">
        <section className="space-y-4">
          {current.imageMime && <CreativeImage versionId={current.id} textSource={current.textSource} imageTextRead={current.hasImageText} />}
          <div className="rounded-md border border-slate-200 bg-white p-4">
            <MatchLegend
              total={claims.length}
              needReview={needReview}
              unchanged={unchanged}
              previousVersionNo={previous?.versionNo}
              approved={asset.status === "approved"}
            />
            <div className="mt-3 border-t border-slate-100 pt-3">
              <AssetText text={current.contentText} claims={claims} findings={findings} />
            </div>
          </div>

          {claims.some((c) => c.precedent) && (
            <div className="rounded-md border border-slate-200 bg-white p-4">
              <h2 className="text-sm font-semibold">Approved before</h2>
              <ul className="mt-2 space-y-2">
                {claims
                  .filter((c) => c.precedent)
                  .map((c) => (
                    <li key={c.id} className="text-sm">
                      <p className={cx(c.match === "matched" ? "text-slate-500" : "text-slate-900")}>{c.text}</p>
                      <p className="text-xs text-slate-500">
                        {c.match === "numbers_changed" ? (
                          <span className="font-medium text-amber-800">
                            Same sentence, numbers changed:{" "}
                            {numberChanges(c.precedent!.exampleText, c.text)
                              .map((n) => `${n.from} → ${n.to}`)
                              .join(", ")}{" "}
                            ·{" "}
                          </span>
                        ) : null}
                        Approved {dateFmt.format(c.precedent!.approvedAt)} by {c.precedent!.approverName}{" "}
                        {c.precedent!.origin === "import" ? (
                          <>(imported: {c.precedent!.importNote})</>
                        ) : (
                          <>
                            in{" "}
                            <Link href={`/review/${c.precedent!.sourceAssetId}`} className="text-teal-700 hover:underline">
                              asset #{c.precedent!.sourceAssetId}
                            </Link>
                          </>
                        )}
                      </p>
                      {c.match === "matched" && !c.precedent!.revokedAt && <RevokeForm precedentId={c.precedent!.id} assetId={asset.id} />}
                    </li>
                  ))}
              </ul>
            </div>
          )}
        </section>

        <aside className="space-y-4">
          <div>
            <h2 className="text-sm font-semibold">
              Findings <span className="font-normal text-slate-600">({findings.filter((f) => f.reviewerStatus === "open").length} open)</span>
            </h2>
            <div className="mt-2 space-y-2">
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
              <FindingsList findings={findings} showRuleIds actions={inReview ? (f) => <FindingControls finding={f} /> : undefined} />
            </div>
          </div>

          {inReview ? (
            <form action={decide} className="space-y-3 rounded-md border border-slate-200 bg-white p-4">
              <input type="hidden" name="assetId" value={asset.id} />
              <input type="hidden" name="versionId" value={current.id} />
              <input type="hidden" name="matchedFingerprint" value={assessment.matchedFingerprint} />
              <h2 className="text-sm font-semibold">Decision</h2>
              <textarea name="note" rows={3} aria-label="Note to the submitter" className={input} placeholder="Note to the submitter (required to request changes unless you accepted a finding)" maxLength={2000} />

              {candidates.length > 0 && (
                <fieldset>
                  <legend className="text-xs font-medium text-slate-700">On approval, remember these sentences as precedents</legend>
                  <ul className="mt-1 max-h-48 space-y-1 overflow-y-auto">
                    {candidates.map(({ claim, eligible, reason }) => (
                      <li key={claim.id}>
                        <label className={cx("flex gap-2 text-xs", !eligible && "text-slate-400")}>
                          <input type="checkbox" name="precedentClaimId" value={claim.id} defaultChecked={eligible} disabled={!eligible} className="mt-0.5" />
                          <span>
                            {claim.text}
                            {!eligible && <span className="block italic">Not reusable: {reason}</span>}
                          </span>
                        </label>
                      </li>
                    ))}
                  </ul>
                </fieldset>
              )}

              <div className="flex gap-2">
                <button name="decision" value="approved" className={button.primary} disabled={blockers.length > 0}>
                  Approve v{current.versionNo}
                </button>
                <button name="decision" value="changes_requested" className={button.secondary}>
                  Request changes
                </button>
              </div>
              {blockers.length > 0 && (
                <ul className="list-disc space-y-0.5 pl-4 text-xs text-slate-500">
                  {blockers.map((b) => (
                    <li key={b.code}>{b.message}</li>
                  ))}
                </ul>
              )}
              <p className="text-xs text-slate-400">An approval covers this exact version. Any later edit needs a new review.</p>
            </form>
          ) : (
            <div className="rounded-md border border-slate-200 bg-white p-4 text-sm text-slate-600">
              {decisions[0]
                ? `${decisions[0].decision.decision === "approved" ? "Approved" : "Changes requested"} by ${decisions[0].reviewerName} ${timeAgo(decisions[0].decision.createdAt)}.`
                : "Not in review."}
            </div>
          )}
          <CheckedFor ai={effectiveAiStatus(detail.aiRun) === "ok"} />
        </aside>
      </div>
    </main>
  );
}

export const metadata: Metadata = { title: "Review · Precedent" };

// The page itself renders instantly with a placeholder; its data-reading part
// streams in behind a Suspense boundary close to the data (Next 16 instant
// navigations: a client navigation shows the fallback at once).
export default function ReviewPage(props: PageProps<"/review/[id]">) {
  return (
    <Suspense fallback={<PageSkeleton title="Review" />}>
      <ReviewContent {...props} />
    </Suspense>
  );
}
