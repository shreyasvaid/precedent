// Reviewer-side reads: the queue, the review page and the queue-header metrics.
import { and, asc, desc, eq, gte, inArray, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { getDb } from "@/db/client";
import { assets, claims, decisions, findings, precedents, reviewOpens, users, versions } from "@/db/schema";
import { assessVersions } from "@/lib/assessment";
import { latestCheckRun, latestVersionsByAsset } from "@/lib/assets";
import { resolvedSincePrevious, unchangedSince } from "@/lib/review";
import { dueAt } from "@/lib/sla";

const RISK_ORDER = { high: 0, medium: 1, low: 2 } as const;

export async function listQueue() {
  const db = getDb();
  const claimer = alias(users, "claimer");
  const rows = await db
    .select({ asset: assets, submitterName: users.name, claimedByName: claimer.name })
    .from(assets)
    .innerJoin(users, eq(users.id, assets.submitterId))
    .leftJoin(claimer, eq(claimer.id, assets.claimedBy))
    .where(eq(assets.status, "in_review"));
  if (rows.length === 0) return [];

  const latest = await latestVersionsByAsset(db, rows.map((r) => r.asset.id));
  const latestIds = [...latest.values()].map((v) => v.id);
  const [assessments, findingRows] = await Promise.all([
    assessVersions(db, latestIds),
    db
      .select({ versionId: findings.versionId, severity: findings.severity, status: findings.reviewerStatus })
      .from(findings)
      .where(inArray(findings.versionId, latestIds)),
  ]);

  return rows
    .map(({ asset, submitterName, claimedByName }) => {
      const v = latest.get(asset.id)!;
      const assessment = assessments.get(v.id)!;
      const open = findingRows.filter((f) => f.versionId === v.id && f.status === "open");
      return {
        ...asset,
        // Live values: they reflect revoked precedents and new approvals immediately.
        riskLevel: assessment.riskLevel,
        fastLane: assessment.fastLane,
        submitterName,
        claimedByName,
        dueAt: dueAt(asset.submittedAt ?? asset.createdAt, asset.launchDate),
        versionNo: v.versionNo,
        totalSentences: assessment.total,
        needReview: assessment.needReview,
        openFindings: open.length,
        openBlockers: open.filter((f) => f.severity === "blocker").length,
      };
    })
    .sort(
      (a, b) =>
        // Riskiest first; within a risk level, the soonest deadline (which is
        // also the oldest item, unless a launch date pulled one in).
        RISK_ORDER[a.riskLevel] - RISK_ORDER[b.riskLevel] || a.dueAt.getTime() - b.dueAt.getTime(),
    );
}

export async function getReviewDetail(assetId: number) {
  const db = getDb();
  const holder = alias(users, "holder");
  const [row] = await db
    .select({ asset: assets, submitter: users, claimedByName: holder.name })
    .from(assets)
    .innerJoin(users, eq(users.id, assets.submitterId))
    .leftJoin(holder, eq(holder.id, assets.claimedBy))
    .where(eq(assets.id, assetId));
  if (!row) return null;
  // Every column except the image bytes, which are served separately.
  const allVersions = await db
    .select({
      id: versions.id,
      assetId: versions.assetId,
      versionNo: versions.versionNo,
      contentText: versions.contentText,
      contentHash: versions.contentHash,
      imageMime: versions.imageMime,
      hasImageText: sql<boolean>`${versions.imageText} is not null`,
      textSource: versions.textSource,
      submittedAt: versions.submittedAt,
      createdAt: versions.createdAt,
    })
    .from(versions)
    .where(eq(versions.assetId, assetId))
    .orderBy(asc(versions.versionNo));
  // Reviewers see the latest *submitted* version; an unsubmitted draft is the submitter's business.
  const submitted = allVersions.filter((v) => v.submittedAt);
  const current = submitted.at(-1) ?? null;
  if (!current) return { ...row, current: null } as const;
  const previous = submitted.at(-2) ?? null;

  const approver = alias(users, "approver");
  const [claimRows, findingRows, decisionRows, previousClaims, assessments, previousAccepted] = await Promise.all([
    db
      .select({
        claim: claims,
        precedent: {
          id: precedents.id,
          approvedAt: precedents.approvedAt,
          sourceAssetId: precedents.sourceAssetId,
          origin: precedents.origin,
          importNote: precedents.importNote,
          exampleText: precedents.exampleText,
          revokedAt: precedents.revokedAt,
        },
        approverName: approver.name,
      })
      .from(claims)
      .leftJoin(precedents, eq(precedents.id, claims.precedentId))
      .leftJoin(approver, eq(approver.id, precedents.approvedBy))
      .where(eq(claims.versionId, current.id))
      .orderBy(asc(claims.idx)),
    db.select().from(findings).where(eq(findings.versionId, current.id)).orderBy(asc(findings.id)),
    db
      .select({ decision: decisions, reviewerName: users.name })
      .from(decisions)
      .innerJoin(users, eq(users.id, decisions.reviewerId))
      .where(eq(decisions.assetId, assetId))
      .orderBy(desc(decisions.createdAt)),
    previous ? db.select({ exactHash: claims.exactHash }).from(claims).where(eq(claims.versionId, previous.id)) : Promise.resolve([]),
    assessVersions(db, [current.id]),
    // What the reviewer asked to be fixed last round.
    previous
      ? db
          .select({ id: findings.id, ruleId: findings.ruleId, quote: findings.quote, explanation: findings.explanation })
          .from(findings)
          .where(and(eq(findings.versionId, previous.id), eq(findings.reviewerStatus, "accepted")))
          .orderBy(asc(findings.id))
      : Promise.resolve([]),
  ]);
  const assessment = assessments.get(current.id)!;
  const aiRun = await latestCheckRun(db, current.id);
  const effective = new Map(assessment.claims.map((c) => [c.id, c.match]));
  const unchanged = unchangedSince(claimRows.map((r) => r.claim), previousClaims);
  return {
    ...row,
    current,
    previous,
    dueAt: dueAt(row.asset.submittedAt ?? row.asset.createdAt, row.asset.launchDate),
    requestedFixes: resolvedSincePrevious(previousAccepted, findingRows),
    assessment,
    aiRun,
    claims: claimRows.map((r) => {
      // A sentence whose precedent was revoked shows as new, with no "approved before" link.
      const match = effective.get(r.claim.id) ?? r.claim.match;
      return {
        ...r.claim,
        match,
        precedent: match !== "new" && r.precedent?.id ? { ...r.precedent, approverName: r.approverName } : null,
        unchangedFromPrevious: unchanged.has(r.claim.exactHash),
      };
    }),
    findings: findingRows,
    decisions: decisionRows,
  } as const;
}

// One row per reviewer per version: the first time they opened it.
export async function recordReviewOpen(assetId: number, versionId: number, reviewerId: number) {
  await getDb().insert(reviewOpens).values({ assetId, versionId, reviewerId }).onConflictDoNothing();
}

// The three throughput numbers in the queue header, over the last 30 days.
export async function queueMetrics() {
  const db = getDb();
  const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

  // 1. Share of sentences submitted in the window that matched an approved precedent.
  const [share] = await db
    .select({
      total: sql<number>`count(*)::int`,
      matched: sql<number>`count(*) filter (where ${claims.match} = 'matched')::int`,
    })
    .from(claims)
    .innerJoin(versions, eq(versions.id, claims.versionId))
    .where(gte(versions.submittedAt, since));
  const matchedShare = share.total ? share.matched / share.total : null;

  // 2. First-pass approval: of assets whose FIRST decision ever falls in the
  //    window, the share where that first decision was an approval.
  const recentFirsts = await db.execute<{ decision: string }>(sql`
    select decision from (
      select distinct on (asset_id) decision, created_at from decisions order by asset_id, created_at asc
    ) f where f.created_at >= ${since}`);
  const decided = recentFirsts.rows.length;
  const firstPass = decided ? recentFirsts.rows.filter((r) => r.decision === "approved").length / decided : null;

  // 3. Median minutes from a reviewer first opening a version to deciding it.
  const timing = await db.execute<{ minutes: number | null }>(sql`
    select percentile_cont(0.5) within group (order by extract(epoch from (d.created_at - o.opened_at)) / 60) as minutes
    from ${decisions} d
    join ${reviewOpens} o on o.version_id = d.version_id and o.reviewer_id = d.reviewer_id
    where d.created_at >= ${since} and o.opened_at <= d.created_at`);
  const minutes = timing.rows[0]?.minutes;
  const medianMinutes = minutes === null || minutes === undefined ? null : Number(minutes);

  return { matchedShare, firstPass, medianMinutes, decided };
}
