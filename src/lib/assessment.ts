// One place that works out, for a version: which sentences effectively match a
// live precedent, how many need review, and its risk level and Fast lane. The
// queue, review page, submitter page, recomputeAsset and decide all use this, so
// they can never disagree.
import { and, eq, inArray } from "drizzle-orm";
import type { Db, Tx } from "@/db/client";
import { assets, claims, decisions, findings, precedents, users, versions } from "@/db/schema";
import type { ClaimMatch } from "@/lib/claims";
import { computeRisk, effectiveMatch } from "@/lib/risk";

export type Assessment = {
  versionId: number;
  claims: { id: number; match: ClaimMatch; precedentId: number | null }[];
  total: number;
  needReview: number;
  riskLevel: "low" | "medium" | "high";
  fastLane: boolean;
  // Ids of sentences shown as approved-before, so a decision can be refused if
  // that set changed (e.g. a precedent was revoked) after the page was loaded.
  matchedFingerprint: string;
  // For a Fast lane item: the approved asset it's an exact resend of.
  fastLaneSource: { assetId: number; title: string; decidedAt: Date } | null;
};

export async function assessVersions(db: Db | Tx, versionIds: number[]): Promise<Map<number, Assessment>> {
  const result = new Map<number, Assessment>();
  if (versionIds.length === 0) return result;

  const [versionRows, claimRows, findingRows] = await Promise.all([
    db
      .select({
        versionId: versions.id,
        sequenceHash: versions.sequenceHash,
        contentHash: versions.contentHash,
        hasImage: versions.imageMime,
        product: assets.product,
        channel: assets.channel,
        submitterType: users.submitterType,
      })
      .from(versions)
      .innerJoin(assets, eq(assets.id, versions.assetId))
      .innerJoin(users, eq(users.id, assets.submitterId))
      .where(inArray(versions.id, versionIds)),
    db
      .select({ id: claims.id, versionId: claims.versionId, idx: claims.idx, match: claims.match, precedentId: claims.precedentId, revokedAt: precedents.revokedAt })
      .from(claims)
      .leftJoin(precedents, eq(precedents.id, claims.precedentId))
      .where(inArray(claims.versionId, versionIds)),
    db
      .select({ versionId: findings.versionId, ruleId: findings.ruleId, severity: findings.severity, status: findings.reviewerStatus })
      .from(findings)
      .where(inArray(findings.versionId, versionIds)),
  ]);

  // Which of these versions say exactly what an approved version said. For a
  // text asset that's the same sentences in the same order; for an image asset
  // it's the same image and text (the content hash covers both), because the
  // visuals were part of what was approved.
  const fingerprints = [...new Set(versionRows.map((v) => v.sequenceHash).filter((h): h is string => Boolean(h)))];
  const approvedRows = fingerprints.length
    ? await db
        .select({
          sequenceHash: versions.sequenceHash,
          contentHash: decisions.contentHash,
          assetId: decisions.assetId,
          title: assets.title,
          decidedAt: decisions.createdAt,
        })
        .from(decisions)
        .innerJoin(versions, eq(versions.id, decisions.versionId))
        .innerJoin(assets, eq(assets.id, decisions.assetId))
        .where(and(eq(decisions.decision, "approved"), inArray(versions.sequenceHash, fingerprints)))
    : [];
  const approved = new Set(approvedRows.map((r) => r.sequenceHash));
  const approvedContent = new Set(approvedRows.map((r) => r.contentHash));

  for (const v of versionRows) {
    const vClaims = claimRows
      .filter((c) => c.versionId === v.versionId)
      .sort((a, b) => a.idx - b.idx)
      .map((c) => {
        const match = effectiveMatch(c.match, c.revokedAt);
        return { id: c.id, match, precedentId: match === "new" ? null : c.precedentId };
      });
    const vFindings = findingRows.filter((f) => f.versionId === v.versionId);
    const isAffiliate = v.submitterType === "affiliate_manager" || v.channel === "affiliate_page";
    const { riskLevel, fastLane } = computeRisk({
      product: v.product,
      isAffiliate,
      openFindings: vFindings.filter((f) => f.status !== "dismissed").map((f) => ({ ruleId: f.ruleId, severity: f.severity })),
      claimMatches: vClaims.map((c) => c.match),
      hasHiddenText: vFindings.some((f) => f.ruleId === "HIDDEN_TEXT"),
      matchesApprovedVersion: v.hasImage ? approvedContent.has(v.contentHash) : Boolean(v.sequenceHash && approved.has(v.sequenceHash)),
      reliesOnRevokedPrecedent: claimRows.some((c) => c.versionId === v.versionId && c.precedentId !== null && c.revokedAt !== null),
    });
    result.set(v.versionId, {
      versionId: v.versionId,
      claims: vClaims,
      total: vClaims.length,
      needReview: vClaims.filter((c) => c.match !== "matched").length,
      riskLevel,
      fastLane,
      matchedFingerprint: vClaims
        .filter((c) => c.match !== "new")
        .map((c) => c.id)
        .sort((a, b) => a - b)
        .join(","),
      fastLaneSource: (() => {
        if (!fastLane) return null;
        const src = approvedRows.find((r) => (v.hasImage ? r.contentHash === v.contentHash : r.sequenceHash === v.sequenceHash));
        return src ? { assetId: src.assetId, title: src.title, decidedAt: src.decidedAt } : null;
      })(),
    });
  }
  return result;
}
