// Reading and writing assets, versions and check results.
import { and, asc, desc, eq, inArray, ne } from "drizzle-orm";
import { getDb } from "@/db/client";
import { assets, checkRuns, claims, decisions, findings, users, versions } from "@/db/schema";
import type { PreflightResult } from "@/lib/preflight";
import { overlaps } from "@/lib/preflight";
import { computeRisk } from "@/lib/risk";
import { ENGINE_VERSION } from "@/rules";

type Db = ReturnType<typeof getDb>;
type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

// Replace a not-yet-submitted version's claims and findings with a fresh check.
export async function saveCheck(tx: Tx, versionId: number, result: PreflightResult) {
  await tx.delete(claims).where(eq(claims.versionId, versionId));
  await tx.delete(findings).where(eq(findings.versionId, versionId));
  if (result.claims.length) {
    await tx.insert(claims).values(
      result.claims.map((c) => ({
        versionId,
        idx: c.idx,
        spanStart: c.start,
        spanEnd: c.end,
        text: c.text,
        exactHash: c.exactHash,
        templateHash: c.templateHash,
        match: c.match,
        precedentId: c.precedent?.id ?? null,
      })),
    );
  }
  if (result.findings.length) {
    await tx.insert(findings).values(
      result.findings.map((f) => ({
        versionId,
        ruleId: f.ruleId,
        source: "fixed" as const,
        severity: f.severity,
        spanStart: f.start,
        spanEnd: f.end,
        quote: f.quote,
        explanation: f.explanation,
        suggestedFix: f.suggestedFix,
      })),
    );
  }
  await tx.insert(checkRuns).values({ versionId, llmStatus: "skipped", model: null, promptVersion: ENGINE_VERSION });
}

export async function latestVersion(db: Db | Tx, assetId: number) {
  const [version] = await db
    .select()
    .from(versions)
    .where(eq(versions.assetId, assetId))
    .orderBy(desc(versions.versionNo))
    .limit(1);
  return version ?? null;
}

// Recalculate risk level and Fast lane from the latest version. Called after
// every change so the stored values never go stale.
export async function recomputeAsset(tx: Tx, assetId: number) {
  const [asset] = await tx.select().from(assets).where(eq(assets.id, assetId));
  const version = await latestVersion(tx, assetId);
  if (!asset || !version) return;
  const [submitter] = await tx.select().from(users).where(eq(users.id, asset.submitterId));
  const live = await tx
    .select({ ruleId: findings.ruleId, severity: findings.severity })
    .from(findings)
    .where(and(eq(findings.versionId, version.id), ne(findings.reviewerStatus, "dismissed")));
  const claimRows = await tx.select({ match: claims.match }).from(claims).where(eq(claims.versionId, version.id));
  const { riskLevel, fastLane } = computeRisk({
    product: asset.product,
    isAffiliate: submitter?.submitterType === "affiliate_manager" || asset.channel === "affiliate_page",
    openFindings: live,
    claimMatches: claimRows.map((c) => c.match),
  });
  await tx.update(assets).set({ riskLevel, fastLane, updatedAt: new Date() }).where(eq(assets.id, assetId));
}

export async function getAssetDetail(assetId: number) {
  const db = getDb();
  const [asset] = await db.select().from(assets).where(eq(assets.id, assetId));
  if (!asset) return null;
  const allVersions = await db
    .select({
      id: versions.id,
      versionNo: versions.versionNo,
      contentText: versions.contentText,
      textSource: versions.textSource,
      submittedAt: versions.submittedAt,
      createdAt: versions.createdAt,
      hasImage: versions.imageMime,
    })
    .from(versions)
    .where(eq(versions.assetId, assetId))
    .orderBy(asc(versions.versionNo));
  const current = allVersions.at(-1)!;
  const [claimRows, findingRows, decisionRows, [submitter]] = await Promise.all([
    db.select().from(claims).where(eq(claims.versionId, current.id)).orderBy(asc(claims.idx)),
    db.select().from(findings).where(eq(findings.versionId, current.id)).orderBy(asc(findings.id)),
    db
      .select({ decision: decisions, reviewerName: users.name })
      .from(decisions)
      .innerJoin(users, eq(users.id, decisions.reviewerId))
      .where(eq(decisions.assetId, assetId))
      .orderBy(desc(decisions.createdAt)),
    db.select().from(users).where(eq(users.id, asset.submitterId)),
  ]);
  return { asset, versions: allVersions, current, claims: claimRows, findings: findingRows, decisions: decisionRows, submitter };
}

export type AssetDetail = NonNullable<Awaited<ReturnType<typeof getAssetDetail>>>;

export async function listAssetsForSubmitter(userId: number) {
  const db = getDb();
  const rows = await db.select().from(assets).where(eq(assets.submitterId, userId)).orderBy(desc(assets.updatedAt));
  if (rows.length === 0) return [];
  const versionRows = await db
    .select({ id: versions.id, assetId: versions.assetId, versionNo: versions.versionNo })
    .from(versions)
    .where(inArray(versions.assetId, rows.map((r) => r.id)));
  const latestByAsset = new Map<number, { id: number; versionNo: number }>();
  for (const v of versionRows) {
    const prev = latestByAsset.get(v.assetId);
    if (!prev || v.versionNo > prev.versionNo) latestByAsset.set(v.assetId, v);
  }
  const latestIds = [...latestByAsset.values()].map((v) => v.id);
  const openRows = await db
    .select({ versionId: findings.versionId, severity: findings.severity })
    .from(findings)
    .where(and(inArray(findings.versionId, latestIds), ne(findings.reviewerStatus, "dismissed")));
  return rows.map((asset) => {
    const latest = latestByAsset.get(asset.id);
    const open = openRows.filter((f) => f.versionId === latest?.id);
    return {
      ...asset,
      versionNo: latest?.versionNo ?? 1,
      openFindings: open.length,
      openBlockers: open.filter((f) => f.severity === "blocker").length,
    };
  });
}

export { overlaps };
