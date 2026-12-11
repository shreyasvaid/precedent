"use server";

// Every action re-checks who is calling: server actions are reachable by a
// direct POST, not only through the UI. Every state change locks the asset row
// and re-checks its state inside the transaction, so double clicks and two
// reviewers acting at once can't both succeed.
import { and, eq, inArray, isNull } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { CHANNELS, PRODUCTS, RATE_SHEET_VERSION } from "@/config/products";
import { getDb } from "@/db/client";
import { assets, checkRuns, claims, decisions, findings, precedents, users, versions } from "@/db/schema";
import { logAudit } from "@/lib/audit";
import { assessVersions } from "@/lib/assessment";
import { ActionError, latestCheckRun, latestVersion, lockAsset, recomputeAsset, saveCheck } from "@/lib/assets";
import { channelGroupOf, contentHash, precedentEligibility } from "@/lib/claims";
import { parseId } from "@/lib/ids";
import { anchorFindings } from "@/lib/llm/anchor";
import { judge, llmEnabled, PROMPT_VERSION } from "@/lib/llm";
import { clientIp, takeLlmBudget } from "@/lib/ratelimit";
import { loadPrecedentIndex, overlaps, preflight } from "@/lib/preflight";
import { approvalBlockers, DISMISS_REASONS, requestChangesBlockers } from "@/lib/review";
import { encodeSession, getCurrentUser, SESSION_COOKIE } from "@/lib/session";

export type FormState = { error?: string; fieldErrors?: Record<string, string> } | undefined;

const MAX_CONTENT = Number(process.env.MAX_CONTENT_CHARS ?? 8000);

// Control characters (NUL and friends, but not tabs or line breaks) can't be
// stored in Postgres text and have no place in ad copy or notes.
const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;
const noControlChars = (s: string) => !/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(s);

function cleanText(value: FormDataEntryValue | null, max: number): string {
  return String(value ?? "").replace(CONTROL_CHARS, "").trim().slice(0, max);
}

export async function choosePersona(formData: FormData) {
  const userId = parseId(formData.get("userId"));
  const [user] = userId ? await getDb().select().from(users).where(eq(users.id, userId)) : [];
  if (!user) redirect("/");
  (await cookies()).set(SESSION_COOKIE, encodeSession(user.id), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 7,
  });
  redirect(user.role === "reviewer" ? "/queue" : "/assets");
}

// ---------------------------------------------------------------- submitter actions

const contentField = z
  .string({ error: "Paste the ad copy to check." })
  .trim()
  .min(1, "Paste the ad copy to check.")
  .max(MAX_CONTENT, `Keep it under ${MAX_CONTENT.toLocaleString()} characters.`)
  .refine(noControlChars, "Remove the control characters from the copy.");

const newAssetSchema = z.object({
  title: z
    .string({ error: "Give the asset a title." })
    .trim()
    .min(1, "Give the asset a title.")
    .max(120, "Keep the title under 120 characters.")
    .refine(noControlChars, "Remove the control characters from the title."),
  product: z.enum(PRODUCTS, { error: "Pick a product." }),
  channel: z.enum(CHANNELS, { error: "Pick a channel." }),
  affiliatePartner: z.string().trim().optional(),
  content: contentField,
});

function fieldErrors(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = String(issue.path[0] ?? "form");
    out[key] ??= issue.message;
  }
  return out;
}

// Create a draft asset and run the pre-flight check on it.
export async function createAndCheck(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await getCurrentUser();
  if (!user || user.role !== "submitter") return { error: "Pick a submitter persona first." };

  const parsed = newAssetSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { fieldErrors: fieldErrors(parsed.error) };
  const input = parsed.data;

  // Submitter type comes from the user record, never from the form.
  const submitterType = user.submitterType ?? "in_house";
  let affiliatePartner: string | null = null;
  if (submitterType === "affiliate_manager") {
    if (!input.affiliatePartner || !user.affiliatePartners?.includes(input.affiliatePartner)) {
      return { fieldErrors: { affiliatePartner: "Pick one of your affiliate partners." } };
    }
    affiliatePartner = input.affiliatePartner;
  }

  const index = await loadPrecedentIndex(input.product, input.channel);
  const result = preflight({ text: input.content, product: input.product, channel: input.channel, submitterType }, index);

  const assetId = await getDb().transaction(async (tx) => {
    const [asset] = await tx
      .insert(assets)
      .values({ title: input.title, product: input.product, channel: input.channel, submitterId: user.id, affiliatePartner })
      .returning({ id: assets.id });
    const [version] = await tx
      .insert(versions)
      .values({ assetId: asset.id, versionNo: 1, contentText: input.content, contentHash: contentHash(input.content) })
      .returning({ id: versions.id });
    await saveCheck(tx, version.id, result);
    await recomputeAsset(tx, asset.id);
    await logAudit(tx, { assetId: asset.id, actorId: user.id, type: "asset_created", payload: { title: input.title } });
    await logAudit(tx, {
      assetId: asset.id,
      actorId: user.id,
      type: "check_run",
      payload: { versionNo: 1, findings: result.findings.length },
    });
    return asset.id;
  });
  redirect(`/assets/${assetId}`);
}

const EDITABLE = new Set(["draft", "changes_requested"]);

// Edit the copy and run the check again. Before submission the draft version is
// updated in place; after "request changes" the first edit starts a new version.
export async function recheck(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await getCurrentUser();
  if (!user || user.role !== "submitter") return { error: "Pick a submitter persona first." };
  const assetId = parseId(formData.get("assetId"));
  const [asset] = assetId
    ? await getDb()
        .select()
        .from(assets)
        .where(and(eq(assets.id, assetId), eq(assets.submitterId, user.id)))
    : [];
  if (!asset) return { error: "Asset not found." };

  const content = contentField.safeParse(formData.get("content"));
  if (!content.success) return { fieldErrors: { content: content.error.issues[0].message } };

  // The check itself is pure and runs before the transaction; the state is
  // re-verified under the lock before anything is written.
  const index = await loadPrecedentIndex(asset.product, asset.channel);
  const result = preflight(
    { text: content.data, product: asset.product, channel: asset.channel, submitterType: user.submitterType ?? "in_house" },
    index,
  );

  try {
    await getDb().transaction(async (tx) => {
      const locked = await lockAsset(tx, asset.id);
      if (!locked || locked.submitterId !== user.id) throw new ActionError("not-found");
      if (!EDITABLE.has(locked.status)) throw new ActionError("locked");
      const current = await latestVersion(tx, asset.id);
      let versionId: number;
      let versionNo: number;
      if (current && !current.submittedAt) {
        await tx
          .update(versions)
          .set({ contentText: content.data, contentHash: contentHash(content.data) })
          .where(and(eq(versions.id, current.id), isNull(versions.submittedAt)));
        versionId = current.id;
        versionNo = current.versionNo;
      } else {
        versionNo = (current?.versionNo ?? 0) + 1;
        const [created] = await tx
          .insert(versions)
          .values({ assetId: asset.id, versionNo, contentText: content.data, contentHash: contentHash(content.data) })
          .returning({ id: versions.id });
        versionId = created.id;
      }
      await saveCheck(tx, versionId, result);
      await recomputeAsset(tx, asset.id);
      await logAudit(tx, { assetId: asset.id, actorId: user.id, type: "check_run", payload: { versionNo, findings: result.findings.length } });
    });
  } catch (err) {
    if (err instanceof ActionError) {
      return { error: err.code === "locked" ? "This asset is with a reviewer and can't be edited right now." : "Asset not found." };
    }
    throw err;
  }
  revalidatePath(`/assets/${asset.id}`);
  return undefined;
}

export async function submitForReview(formData: FormData) {
  const user = await getCurrentUser();
  if (!user || user.role !== "submitter") redirect("/");
  const assetId = parseId(formData.get("assetId"));
  if (!assetId) redirect("/assets");

  await getDb().transaction(async (tx) => {
    const asset = await lockAsset(tx, assetId);
    if (!asset || asset.submitterId !== user.id || !EDITABLE.has(asset.status)) return;
    const current = await latestVersion(tx, asset.id);
    if (!current) return;
    const now = new Date();
    // Only an unsubmitted version can be sent; a double submit finds nothing to do.
    const [sent] = await tx
      .update(versions)
      .set({ submittedAt: now })
      .where(and(eq(versions.id, current.id), isNull(versions.submittedAt)))
      .returning({ id: versions.id });
    if (!sent) return;
    await tx
      .update(assets)
      .set({ status: "in_review", submittedAt: now, hasUpdateForSubmitter: false, updatedAt: now })
      .where(eq(assets.id, asset.id));
    await recomputeAsset(tx, asset.id);
    await logAudit(tx, {
      assetId: asset.id,
      actorId: user.id,
      type: "submitted",
      payload: { versionNo: current.versionNo, contentHash: current.contentHash },
    });
  });
  redirect(`/assets/${assetId}`);
}

// ---------------------------------------------------------------- reviewer actions

async function requireReviewer() {
  const user = await getCurrentUser();
  if (!user || user.role !== "reviewer") redirect("/");
  return user;
}

export async function setFindingStatus(formData: FormData) {
  const reviewer = await requireReviewer();
  const findingId = parseId(formData.get("findingId"));
  const status = z.enum(["open", "accepted", "dismissed"]).safeParse(formData.get("status"));
  if (!findingId || !status.success) redirect("/queue");

  let dismissReason: string | null = null;
  const db = getDb();
  const [located] = await db
    .select({ assetId: versions.assetId })
    .from(findings)
    .innerJoin(versions, eq(versions.id, findings.versionId))
    .where(eq(findings.id, findingId));
  if (!located) redirect("/queue");
  if (status.data === "dismissed") {
    const reason = z.enum(DISMISS_REASONS).safeParse(formData.get("reason"));
    if (!reason.success) redirect(`/review/${located.assetId}?error=dismiss-reason`);
    const note = cleanText(formData.get("reasonNote"), 300);
    dismissReason = reason.data === "Other" && note ? `Other: ${note}` : reason.data;
  }

  try {
    await db.transaction(async (tx) => {
      // Under the lock: the finding must be on the latest submitted version of an asset in review.
      const asset = await lockAsset(tx, located.assetId);
      const latest = asset ? await latestVersion(tx, asset.id) : null;
      const [finding] = await tx.select().from(findings).where(eq(findings.id, findingId));
      if (!asset || asset.status !== "in_review" || !latest?.submittedAt || finding?.versionId !== latest.id) {
        throw new ActionError("not-reviewable");
      }
      await tx.update(findings).set({ reviewerStatus: status.data, dismissReason }).where(eq(findings.id, finding.id));
      await recomputeAsset(tx, asset.id);
      await logAudit(tx, {
        assetId: asset.id,
        actorId: reviewer.id,
        type: `finding_${status.data === "open" ? "reopened" : status.data}`,
        payload: { findingId: finding.id, ruleId: finding.ruleId, source: finding.source, reason: dismissReason },
      });
    });
  } catch (err) {
    if (err instanceof ActionError) redirect(`/review/${located.assetId}?error=${err.code}`);
    throw err;
  }
  revalidatePath(`/review/${located.assetId}`);
}

export async function decide(formData: FormData) {
  const reviewer = await requireReviewer();
  const assetId = parseId(formData.get("assetId"));
  // The version the reviewer was looking at; the decision is refused if it isn't the latest.
  const versionId = parseId(formData.get("versionId"));
  // Which sentences the page showed as approved-before when the reviewer loaded it.
  const shownFingerprint = String(formData.get("matchedFingerprint") ?? "");
  const decision = z.enum(["approved", "changes_requested"]).safeParse(formData.get("decision"));
  const note = cleanText(formData.get("note"), 2000);
  const chosenClaimIds = formData.getAll("precedentClaimId").map((v) => parseId(v)).filter((v): v is number => v !== null);
  if (!assetId || !versionId || !decision.success) redirect("/queue");

  try {
    await getDb().transaction(async (tx) => {
      const asset = await lockAsset(tx, assetId);
      if (!asset) throw new ActionError("not-in-review");
      const version = await latestVersion(tx, asset.id);
      if (!version || version.id !== versionId) throw new ActionError("stale-version");
      const versionFindings = await tx.select().from(findings).where(eq(findings.versionId, version.id));
      const assessment = (await assessVersions(tx, [version.id])).get(version.id);
      // A precedent the page relied on was revoked (or a new one matched) since the
      // page loaded: the reviewer has to look again.
      if (!assessment || assessment.matchedFingerprint !== shownFingerprint) throw new ActionError("matches-changed");

      const blockers =
        decision.data === "approved"
          ? approvalBlockers({
              reviewerId: reviewer.id,
              submitterId: asset.submitterId,
              status: asset.status,
              versionSubmitted: Boolean(version.submittedAt),
              findings: versionFindings,
            })
          : requestChangesBlockers({
              reviewerId: reviewer.id,
              submitterId: asset.submitterId,
              status: asset.status,
              note,
              acceptedFindings: versionFindings.filter((f) => f.reviewerStatus === "accepted").length,
            });
      if (blockers.length) throw new ActionError(blockers[0].code);

      // Which chosen sentences may become precedents, re-checked here on the
      // server; the checkboxes in the page are only a convenience.
      const versionClaims = (await tx.select().from(claims).where(eq(claims.versionId, version.id))).sort((a, b) => a.idx - b.idx);
      const effective = new Map(assessment.claims.map((c) => [c.id, c.match]));
      const hasHiddenText = versionFindings.some((f) => f.ruleId === "HIDDEN_TEXT");
      const toStore =
        decision.data === "approved"
          ? versionClaims.filter(
              (c, i) =>
                chosenClaimIds.includes(c.id) &&
                effective.get(c.id) !== "matched" &&
                precedentEligibility({
                  sentence: c.text,
                  nextSentence: versionClaims[i + 1]?.text ?? null,
                  hasFinding: versionFindings.some((f) =>
                    overlaps({ start: f.spanStart, end: f.spanEnd }, { start: c.spanStart, end: c.spanEnd }),
                  ),
                  assetHasHiddenText: hasHiddenText,
                }).eligible,
            )
          : [];

      const now = new Date();
      const [row] = await tx
        .insert(decisions)
        .values({
          assetId: asset.id,
          versionId: version.id,
          contentHash: version.contentHash, // the approval covers exactly this content
          reviewerId: reviewer.id,
          decision: decision.data,
          note: note || null,
        })
        .returning({ id: decisions.id });
      await tx.update(assets).set({ status: decision.data, hasUpdateForSubmitter: true, updatedAt: now }).where(eq(assets.id, asset.id));

      let stored = 0;
      const unique = [...new Map(toStore.map((c) => [c.exactHash, c])).values()];
      if (unique.length) {
        // A sentence that already has a live precedent (e.g. approved in another
        // asset a moment ago) is skipped rather than failing the whole decision.
        const inserted = await tx
          .insert(precedents)
          .values(
            unique.map((c) => ({
              exactHash: c.exactHash,
              templateHash: c.templateHash,
              product: asset.product,
              channelGroup: channelGroupOf(asset.channel),
              rateSheetVersion: RATE_SHEET_VERSION,
              exampleText: c.text,
              sourceDecisionId: row.id,
              sourceAssetId: asset.id,
              approvedBy: reviewer.id,
              approvedAt: now,
            })),
          )
          .onConflictDoNothing({ target: precedents.exactHash, where: isNull(precedents.revokedAt) })
          .returning({ id: precedents.id });
        stored = inserted.length;
      }
      await recomputeAsset(tx, asset.id);
      await logAudit(tx, {
        assetId: asset.id,
        actorId: reviewer.id,
        type: decision.data === "approved" ? "approved" : "changes_requested",
        payload: { versionNo: version.versionNo, contentHash: version.contentHash, note: note || null, precedentsCreated: stored },
      });
    });
  } catch (err) {
    if (err instanceof ActionError) redirect(`/review/${assetId}?error=${err.code}`);
    throw err;
  }
  redirect(`/queue?decided=${assetId}`);
}

export async function revokePrecedent(formData: FormData) {
  const reviewer = await requireReviewer();
  const precedentId = parseId(formData.get("precedentId"));
  const returnTo = parseId(formData.get("assetId"));
  const back = returnTo ? `/review/${returnTo}` : "/queue";
  const reason = cleanText(formData.get("reason"), 300);
  if (!precedentId) redirect(back);
  if (!reason) redirect(returnTo ? `${back}?error=revoke-reason` : back);

  await getDb().transaction(async (tx) => {
    // Assets still in progress whose sentences lean on this precedent. Lock them
    // first, in id order, before touching the precedent: every other action also
    // locks an asset before anything else, so this order can't deadlock.
    const affected = await tx
      .selectDistinct({ assetId: assets.id })
      .from(claims)
      .innerJoin(versions, eq(versions.id, claims.versionId))
      .innerJoin(assets, eq(assets.id, versions.assetId))
      .where(and(eq(claims.precedentId, precedentId), inArray(assets.status, ["draft", "in_review", "changes_requested"])));
    const assetIds = affected.map((a) => a.assetId).sort((x, y) => x - y);
    for (const id of assetIds) await lockAsset(tx, id);

    // Only a live precedent can be revoked; a double submit finds nothing to do.
    // Sentence rows are never rewritten: anything matched to a revoked precedent
    // is read as "new" (see effectiveMatch), so history stays intact.
    const [revoked] = await tx
      .update(precedents)
      .set({ revokedAt: new Date(), revokedBy: reviewer.id, revokeReason: reason })
      .where(and(eq(precedents.id, precedentId), isNull(precedents.revokedAt)))
      .returning();
    if (!revoked) return;
    for (const id of assetIds) await recomputeAsset(tx, id);
    await logAudit(tx, {
      assetId: revoked.sourceAssetId,
      actorId: reviewer.id,
      type: "precedent_revoked",
      payload: { precedentId, text: revoked.exampleText, reason, assetsAffected: assetIds },
    });
  });
  revalidatePath(back);
}

// ---------------------------------------------------------------- AI pass

const STALE_RUN_MS = 60_000;

// Runs the AI pass for a version after its page has loaded, so the fixed-rule
// results show instantly. Advisory and add-only: it can add findings (raising
// risk), never remove or downgrade fixed ones, and never approve anything.
export async function runAiCheck(rawVersionId: number, retry = false): Promise<void> {
  const user = await getCurrentUser();
  const versionId = parseId(String(rawVersionId));
  if (!user || !versionId || !llmEnabled()) return;
  const db = getDb();
  const [row] = await db
    .select({ version: versions, asset: assets, submitterType: users.submitterType })
    .from(versions)
    .innerJoin(assets, eq(assets.id, versions.assetId))
    .innerJoin(users, eq(users.id, assets.submitterId))
    .where(eq(versions.id, versionId));
  if (!row) return;
  // Same visibility as the pages: submitters their own assets, reviewers submitted versions.
  if (user.role === "submitter" && row.asset.submitterId !== user.id) return;
  if (user.role === "reviewer" && !row.version.submittedAt) return;

  // Claim the run: only one request moves it to "running".
  const run = await latestCheckRun(db, versionId);
  if (!run) return;
  const stale = run.llmStatus === "running" && (!run.startedAt || Date.now() - run.startedAt.getTime() > STALE_RUN_MS);
  const claimable = run.llmStatus === "pending" || stale || (retry && run.llmStatus === "unavailable");
  if (!claimable) return;
  const [claimed] = await db
    .update(checkRuns)
    .set({ llmStatus: "running", startedAt: new Date(), error: null })
    .where(and(eq(checkRuns.id, run.id), eq(checkRuns.llmStatus, run.llmStatus)))
    .returning({ id: checkRuns.id });
  if (!claimed) return;

  const finish = async (values: Partial<typeof checkRuns.$inferInsert>) => {
    await db.update(checkRuns).set(values).where(and(eq(checkRuns.id, run.id), eq(checkRuns.llmStatus, "running")));
    revalidatePath(`/assets/${row.asset.id}`);
    revalidatePath(`/review/${row.asset.id}`);
  };

  const budget = await takeLlmBudget(await clientIp());
  if (!budget.ok) return finish({ llmStatus: "unavailable", error: budget.reason });

  const [claimRows, fixedRows] = await Promise.all([
    db.select().from(claims).where(eq(claims.versionId, versionId)),
    db.select({ ruleId: findings.ruleId }).from(findings).where(and(eq(findings.versionId, versionId), eq(findings.source, "fixed"))),
  ]);
  const ordered = claimRows.sort((a, b) => a.idx - b.idx);
  const result = await judge({
    product: row.asset.product,
    channel: row.asset.channel,
    submitterType: row.submitterType ?? "in_house",
    alreadyFlagged: [...new Set(fixedRows.map((f) => f.ruleId))],
    sentences: ordered.map((c) => ({ text: c.text, isNew: c.match !== "matched" })),
  });
  if (result.status === "unavailable") {
    return finish({ llmStatus: "unavailable", error: result.error, model: result.model, latencyMs: result.latencyMs });
  }

  const anchored = anchorFindings(
    row.version.contentText,
    ordered.map((c) => ({ start: c.spanStart, end: c.spanEnd, text: c.text })),
    result.findings,
    Number(process.env.LLM_MIN_CONFIDENCE ?? 0.6),
  );
  await db.transaction(async (tx) => {
    await lockAsset(tx, row.asset.id);
    // Discard the result if the copy changed while the model was thinking, or
    // a newer check replaced this run.
    const [now] = await tx.select({ contentHash: versions.contentHash }).from(versions).where(eq(versions.id, versionId));
    const latest = await latestCheckRun(tx, versionId);
    if (!now || now.contentHash !== row.version.contentHash || latest?.id !== run.id || latest.llmStatus !== "running") return;
    await tx.delete(findings).where(and(eq(findings.versionId, versionId), eq(findings.source, "llm")));
    if (anchored.findings.length) {
      await tx.insert(findings).values(
        anchored.findings.map((f) => ({
          versionId,
          ruleId: f.ruleId,
          source: "llm" as const,
          severity: f.severity,
          spanStart: f.start,
          spanEnd: f.end,
          quote: f.quote,
          explanation: f.explanation,
          suggestedFix: f.suggestedFix,
          confidence: f.confidence,
        })),
      );
    }
    await tx
      .update(checkRuns)
      .set({
        llmStatus: "ok",
        model: result.model,
        promptVersion: PROMPT_VERSION,
        latencyMs: result.latencyMs,
        unanchoredDropped: anchored.unanchoredDropped,
        error: null,
      })
      .where(eq(checkRuns.id, run.id));
    await recomputeAsset(tx, row.asset.id);
    await logAudit(tx, {
      assetId: row.asset.id,
      actorId: user.id,
      type: "ai_check",
      payload: {
        versionNo: row.version.versionNo,
        model: result.model,
        cached: result.cached,
        findings: anchored.findings.length,
        unanchoredDropped: anchored.unanchoredDropped,
        lowConfidenceDropped: anchored.lowConfidenceDropped,
      },
    });
  });
  revalidatePath(`/assets/${row.asset.id}`);
  revalidatePath(`/review/${row.asset.id}`);
}
