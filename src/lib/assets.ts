// Reading and writing assets, versions and check results.
import { and, asc, desc, eq, inArray, isNull, ne, sql } from "drizzle-orm";
import { getDb, type Db, type Tx } from "@/db/client";
import { assets, checkRuns, claims, decisions, findings, precedents, users, versions } from "@/db/schema";
import { assessVersions } from "@/lib/assessment";
import { sequenceHash } from "@/lib/claims";
import type { PreflightResult } from "@/lib/preflight";
import { llmEnabled } from "@/lib/llm";
import { ENGINE_VERSION } from "@/rules";
import { resolvedSincePrevious } from "@/lib/review";

// Lock the asset row for the rest of the transaction. Every state change goes
// through this, so concurrent requests (double clicks, two reviewers) run one
// after another and each re-checks the state the previous one left behind.
export async function lockAsset(tx: Tx, assetId: number) {
  const [asset] = await tx.select().from(assets).where(eq(assets.id, assetId)).for("update");
  return asset ?? null;
}

// Thrown inside a transaction to roll it back; the action turns it into a redirect.
export class ActionError extends Error {
  constructor(public code: string) {
    super(code);
  }
}

// Replace a not-yet-submitted version's claims and findings with a fresh check.
export async function saveCheck(tx: Tx, versionId: number, result: PreflightResult) {
  // The precedent index was loaded before this transaction; a precedent revoked
  // in between must not count as a match.
  const referenced = [...new Set(result.claims.flatMap((c) => (c.precedent ? [c.precedent.id] : [])))];
  const live = referenced.length
    ? new Set(
        (
          await tx
            .select({ id: precedents.id })
            .from(precedents)
            .where(and(inArray(precedents.id, referenced), isNull(precedents.revokedAt)))
        ).map((p) => p.id),
      )
    : new Set<number>();
  const checkedClaims = result.claims.map((c) =>
    c.precedent && !live.has(c.precedent.id) ? { ...c, match: "new" as const, precedent: null } : c,
  );
  await tx.delete(claims).where(eq(claims.versionId, versionId));
  await tx.delete(findings).where(eq(findings.versionId, versionId));
  if (checkedClaims.length) {
    await tx.insert(claims).values(
      checkedClaims.map((c) => ({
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
  await tx
    .update(versions)
    .set({ sequenceHash: sequenceHash(result.claims.map((c) => c.exactHash)) })
    .where(eq(versions.id, versionId));
  // The AI pass runs after the page loads (runAiCheck); until then it's pending.
  await tx.insert(checkRuns).values({ versionId, llmStatus: llmEnabled() ? "pending" : "skipped", model: null, promptVersion: ENGINE_VERSION });
}

// A run "running" for longer than this is assumed stuck (its request died) and
// may be retried.
export const STALE_RUN_MS = 60_000;

export type AiStatus = "pending" | "running" | "ok" | "unavailable" | "skipped";

// What a run's AI status effectively is right now: with the AI pass switched
// off, unfinished runs are "skipped"; a run stuck in "running" is "unavailable".
export function effectiveAiStatus(run: { llmStatus: AiStatus; startedAt: Date | null } | null): AiStatus {
  if (!run) return "skipped";
  const unfinished = run.llmStatus === "pending" || run.llmStatus === "running";
  if (unfinished && !llmEnabled()) return "skipped";
  if (run.llmStatus === "running" && (!run.startedAt || Date.now() - run.startedAt.getTime() > STALE_RUN_MS)) return "unavailable";
  return run.llmStatus;
}

export async function latestCheckRun(db: Db | Tx, versionId: number) {
  const [run] = await db.select().from(checkRuns).where(eq(checkRuns.versionId, versionId)).orderBy(desc(checkRuns.id)).limit(1);
  return run ?? null;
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

// Store the latest version's risk level and Fast lane on the asset (a snapshot;
// pages compute it live with assessVersions). Called after every change.
export async function recomputeAsset(tx: Tx, assetId: number) {
  const version = await latestVersion(tx, assetId);
  if (!version) return;
  const assessment = (await assessVersions(tx, [version.id])).get(version.id);
  if (!assessment) return;
  await tx
    .update(assets)
    .set({ riskLevel: assessment.riskLevel, fastLane: assessment.fastLane, updatedAt: new Date() })
    .where(eq(assets.id, assetId));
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
      hasImageText: sql<boolean>`${versions.imageText} is not null`,
    })
    .from(versions)
    .where(eq(versions.assetId, assetId))
    .orderBy(asc(versions.versionNo));
  const current = allVersions.at(-1)!;
  const [claimRows, findingRows, decisionRows, [submitter], assessments] = await Promise.all([
    db.select().from(claims).where(eq(claims.versionId, current.id)).orderBy(asc(claims.idx)),
    db.select().from(findings).where(eq(findings.versionId, current.id)).orderBy(asc(findings.id)),
    db
      .select({ decision: decisions, reviewerName: users.name })
      .from(decisions)
      .innerJoin(users, eq(users.id, decisions.reviewerId))
      .where(eq(decisions.assetId, assetId))
      .orderBy(desc(decisions.createdAt)),
    db.select().from(users).where(eq(users.id, asset.submitterId)),
    assessVersions(db, [current.id]),
  ]);
  const aiRun = await latestCheckRun(db, current.id);
  // Effective matches: a sentence whose precedent was revoked shows as new.
  const assessment = assessments.get(current.id)!;
  const effective = new Map(assessment.claims.map((c) => [c.id, c.match]));
  const shownClaims = claimRows.map((c) => ({ ...c, match: effective.get(c.id) ?? c.match }));
  // After "request changes", the accepted findings from that round stay visible
  // to the submitter as a checklist, even once they start editing a new version.
  const lastRequest = decisionRows.find((d) => d.decision.decision === "changes_requested");
  // Each item is marked resolved once the current version no longer triggers it.
  const requested =
    lastRequest && lastRequest.decision.versionId !== current.id
      ? await db
          .select()
          .from(findings)
          .where(and(eq(findings.versionId, lastRequest.decision.versionId), eq(findings.reviewerStatus, "accepted")))
          .orderBy(asc(findings.id))
      : [];
  const checklist = resolvedSincePrevious(requested, findingRows);
  return { asset, versions: allVersions, current, claims: shownClaims, findings: findingRows, decisions: decisionRows, submitter, checklist, assessment, aiRun };
}

// The newest version of each of these assets, keyed by asset id.
export async function latestVersionsByAsset(db: Db, assetIds: number[]) {
  const versionRows = await db
    .select({ id: versions.id, assetId: versions.assetId, versionNo: versions.versionNo })
    .from(versions)
    .where(inArray(versions.assetId, assetIds));
  const latest = new Map<number, { id: number; versionNo: number }>();
  for (const v of versionRows) {
    const prev = latest.get(v.assetId);
    if (!prev || v.versionNo > prev.versionNo) latest.set(v.assetId, v);
  }
  return latest;
}

export async function listAssetsForSubmitter(userId: number) {
  const db = getDb();
  const rows = await db.select().from(assets).where(eq(assets.submitterId, userId)).orderBy(desc(assets.updatedAt));
  if (rows.length === 0) return [];
  const latestByAsset = await latestVersionsByAsset(db, rows.map((r) => r.id));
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
