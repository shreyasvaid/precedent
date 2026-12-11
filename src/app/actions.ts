"use server";

// Every action re-checks who is calling: server actions are reachable by a
// direct POST, not only through the UI. Every state change locks the asset row
// and re-checks its state inside the transaction, so double clicks and two
// reviewers acting at once can't both succeed.
import { and, desc, eq, inArray, isNotNull, isNull } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { CHANNELS, PRODUCTS, RATE_SHEET_VERSION } from "@/config/products";
import { getDb } from "@/db/client";
import { assets, checkRuns, claims, decisions, findings, precedents, users, versions } from "@/db/schema";
import { logAudit } from "@/lib/audit";
import { markAllRead, notifyDecision, notifyResubmitted } from "@/lib/notifications";
import { assessVersions } from "@/lib/assessment";
import { ActionError, effectiveAiStatus, latestCheckRun, latestVersion, lockAsset, recomputeAsset, saveCheck } from "@/lib/assets";
import { channelGroupOf, contentHash, precedentEligibility } from "@/lib/claims";
import { parseId } from "@/lib/ids";
import { recordReviewOpen } from "@/lib/queue";
import { tourDestination } from "@/lib/tour";
import { parseLaunchDate } from "@/lib/sla";
import { readUploadedImage } from "@/lib/image";
import { extractText } from "@/lib/llm/extract";
import { anchorFindings } from "@/lib/llm/anchor";
import { judge, llmEnabled } from "@/lib/llm";
import { PROMPT_VERSION } from "@/lib/llm/prompt";
import { clientIp, takeLlmBudget } from "@/lib/ratelimit";
import { planImport } from "@/lib/import";
import { loadPrecedentIndex, loadRevokedHashes, overlaps, preflight } from "@/lib/preflight";
import { imageTextFindings } from "@/rules/image-text";
import { approvalBlockers, DISMISS_REASONS, requestChangesBlockers } from "@/lib/review";
import { encodeSession, getCurrentUser } from "@/lib/session";
import { SESSION_COOKIE } from "@/lib/session-token";

// Values travel back with errors so the form doesn't lose what was typed.
export type FormState = { error?: string; fieldErrors?: Record<string, string>; values?: Record<string, string> } | undefined;

const MAX_CONTENT = Number(process.env.MAX_CONTENT_CHARS ?? 8000);

// Control characters (NUL and friends, but not tabs or line breaks) can't be
// stored in Postgres text and have no place in ad copy or notes.
const CONTROL_CHAR = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;
const noControlChars = (s: string) => !CONTROL_CHAR.test(s);

function cleanText(value: FormDataEntryValue | null, max: number): string {
  return String(value ?? "").replace(new RegExp(CONTROL_CHAR, "g"), "").trim().slice(0, max);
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
  redirect(tourDestination(formData.get("next"), user.role) ?? (user.role === "reviewer" ? "/queue" : "/assets"));
}


// ---------------------------------------------------------------- submitter actions

// Browsers submit line breaks as \r\n; store \n so the same text always
// hashes the same, however it arrived.
const normalizeLineBreaks = (v: unknown) => (typeof v === "string" ? v.replace(/\r\n?/g, "\n") : v);

const contentField = z.preprocess(
  normalizeLineBreaks,
  z
    .string({ error: "Paste the ad copy to check." })
    .trim()
  .min(1, "Paste the ad copy to check.")
  .max(MAX_CONTENT, `Keep it under ${MAX_CONTENT.toLocaleString()} characters.`)
    .refine(noControlChars, "Remove the control characters from the copy."),
);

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
  // Optional when an image is uploaded: the text is then extracted from it.
  content: z.string().optional(),
});

function fieldErrors(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = String(issue.path[0] ?? "form");
    out[key] ??= issue.message;
  }
  return out;
}

type ImageRead = { ok: true; text: string } | { ok: false; message: string };

// Reads the text in an uploaded image, with user-facing messages that say why
// it didn't work.
async function readImageText(image: { bytes: Buffer; mime: string }): Promise<ImageRead> {
  if (!llmEnabled()) return { ok: false, message: "Reading text from images is switched off. Paste the copy instead." };
  const budget = await takeLlmBudget(await clientIp());
  if (!budget.ok) return { ok: false, message: "Too many AI requests right now. Paste the copy, or try again in a minute." };
  const extracted = await extractText(image.bytes, image.mime);
  if (extracted.status !== "ok") {
    const busy = extracted.error === "rate_limited";
    return { ok: false, message: busy ? "The AI service is busy right now. Try again in a minute, or paste the copy instead." : "Reading the image failed. Try again, or paste the copy instead." };
  }
  const text = String(normalizeLineBreaks(extracted.text)).replace(new RegExp(CONTROL_CHAR, "g"), "").trim();
  if (!text) return { ok: false, message: "No text was found in the image. Paste the copy instead." };
  return { ok: true, text: text.slice(0, MAX_CONTENT) };
}

// Create a draft asset and run the pre-flight check on it.
export async function createAndCheck(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await getCurrentUser();
  if (!user || user.role !== "submitter") return { error: "Pick a submitter persona first." };

  const fields = Object.fromEntries([...formData.entries()].filter(([, v]) => typeof v === "string")) as Record<string, string>;
  const values = { title: fields.title ?? "", product: fields.product ?? "", channel: fields.channel ?? "", affiliatePartner: fields.affiliatePartner ?? "", launchDate: fields.launchDate ?? "", content: fields.content ?? "" };
  const parsed = newAssetSchema.safeParse(fields);
  if (!parsed.success) return { fieldErrors: fieldErrors(parsed.error), values };
  const input = parsed.data;
  const launch = parseLaunchDate(fields.launchDate);
  if (!launch.ok) return { fieldErrors: { launchDate: "Pick a launch date from today to a year out, or leave it empty." }, values };

  // Submitter type comes from the user record, never from the form.
  const submitterType = user.submitterType ?? "in_house";
  let affiliatePartner: string | null = null;
  if (submitterType === "affiliate_manager") {
    if (!input.affiliatePartner || !user.affiliatePartners?.includes(input.affiliatePartner)) {
      return { fieldErrors: { affiliatePartner: "Pick one of your affiliate partners." }, values };
    }
    affiliatePartner = input.affiliatePartner;
  }

  // An image upload: PNG/JPEG by its bytes, size-capped. Its text is always read
  // (one AI call, counted against the AI limits), so every check can compare the
  // reviewed text with what the image says. With no pasted copy, the text read
  // from the image becomes the text under review; with a pasted copy deck, the
  // deck is reviewed and differences from the image are flagged.
  const upload = formData.get("image");
  let image: { bytes: Buffer; mime: string } | null = null;
  if (upload instanceof File && upload.size > 0) {
    const checked = await readUploadedImage(upload);
    if (!checked.ok) return { fieldErrors: { image: checked.error }, values };
    image = { bytes: checked.bytes, mime: checked.mime };
  }
  const pasted = String(normalizeLineBreaks(input.content ?? "")).trim();
  let imageText: string | null = null;
  if (image) {
    const read = await readImageText(image);
    if (read.ok) imageText = read.text;
    else if (!pasted) return { fieldErrors: { image: read.message }, values };
    // With a pasted deck, a failed read isn't fatal: the reviewer is told the
    // image's own text wasn't compared.
  }
  const text = pasted || imageText || "";
  const textSource: "pasted" | "extracted" = pasted ? "pasted" : "extracted";
  const content = contentField.safeParse(text);
  if (!content.success) {
    return { fieldErrors: { content: image ? content.error.issues[0].message : "Paste the ad copy, or upload an image." }, values };
  }
  const copy = content.data;

  const index = await loadPrecedentIndex(input.product, input.channel);
  const ctx = { text: copy, product: input.product, channel: input.channel, submitterType };
  const result = preflight(ctx, index);
  if (imageText) result.findings.push(...imageTextFindings(ctx, imageText));

  const assetId = await getDb().transaction(async (tx) => {
    const [asset] = await tx
      .insert(assets)
      .values({ title: input.title, product: input.product, channel: input.channel, submitterId: user.id, affiliatePartner, launchDate: launch.value })
      .returning({ id: assets.id });
    const [version] = await tx
      .insert(versions)
      .values({
        assetId: asset.id,
        versionNo: 1,
        contentText: copy,
        contentHash: contentHash(copy, image?.bytes),
        imageData: image?.bytes ?? null,
        imageMime: image?.mime ?? null,
        imageText,
        textSource,
      })
      .returning({ id: versions.id });
    await saveCheck(tx, version.id, result);
    await recomputeAsset(tx, asset.id);
    await logAudit(tx, {
      assetId: asset.id,
      actorId: user.id,
      type: "asset_created",
      payload: { title: input.title, image: image ? { mime: image.mime, bytes: image.bytes.length } : null, textSource },
    });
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
  const ctx = { text: content.data, product: asset.product, channel: asset.channel, submitterType: user.submitterType ?? "in_house" };
  const result = preflight(ctx, index);
  // Image assets: compare with what the image says (stored text, no model call).
  const [imageRow] = await getDb()
    .select({ imageText: versions.imageText })
    .from(versions)
    .where(eq(versions.assetId, asset.id))
    .orderBy(desc(versions.versionNo))
    .limit(1);
  if (imageRow?.imageText) result.findings.push(...imageTextFindings(ctx, imageRow.imageText));

  try {
    await getDb().transaction(async (tx) => {
      const locked = await lockAsset(tx, asset.id);
      if (!locked || locked.submitterId !== user.id) throw new ActionError("not-found");
      if (!EDITABLE.has(locked.status)) throw new ActionError("locked");
      const current = await latestVersion(tx, asset.id);
      let versionId: number;
      let versionNo: number;
      // The creative image carries over; only the text is edited here.
      const image = current?.imageData ?? null;
      // Text read from the image stays "extracted" while it matches what was read;
      // any difference makes it "extracted_edited" so the reviewer knows.
      const textSource =
        !current || current.textSource === "pasted"
          ? ("pasted" as const)
          : content.data === current.imageText
            ? ("extracted" as const)
            : ("extracted_edited" as const);
      const values = { contentText: content.data, contentHash: contentHash(content.data, image), textSource };
      if (current && !current.submittedAt) {
        await tx
          .update(versions)
          .set(values)
          .where(and(eq(versions.id, current.id), isNull(versions.submittedAt)));
        versionId = current.id;
        versionNo = current.versionNo;
      } else {
        versionNo = (current?.versionNo ?? 0) + 1;
        const [created] = await tx
          .insert(versions)
          .values({
            assetId: asset.id,
            versionNo,
            ...values,
            imageData: image,
            imageMime: current?.imageMime ?? null,
            imageText: current?.imageText ?? null,
          })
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
    if (current.versionNo > 1) await notifyResubmitted(tx, { asset, versionNo: current.versionNo, submitterName: user.name });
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
    if (reason.data === "Other" && !note) redirect(`/review/${located.assetId}?error=other-note`);
    dismissReason = reason.data === "Other" ? `Other: ${note}` : reason.data;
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
      // Claims keep two reviewers off the same item; taking one over is explicit.
      if (asset.claimedBy && asset.claimedBy !== reviewer.id) throw new ActionError("claimed-by-other");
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
              aiStatus: effectiveAiStatus(await latestCheckRun(tx, version.id)),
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
      await tx
        .update(assets)
        .set({ status: decision.data, hasUpdateForSubmitter: true, claimedBy: null, claimedAt: null, updatedAt: now })
        .where(eq(assets.id, asset.id));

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
      await notifyDecision(tx, {
        asset,
        versionNo: version.versionNo,
        reviewerName: reviewer.name,
        decision: decision.data,
        note: note || null,
        findings: versionFindings,
        precedentsCreated: stored,
      });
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
  const back = formData.get("from") === "precedents" ? "/precedents" : returnTo ? `/review/${returnTo}` : "/queue";
  const reason = cleanText(formData.get("reason"), 300);
  if (!precedentId) redirect(back);
  if (!reason) redirect(`${back}?error=revoke-reason`);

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
      assetId: revoked.sourceAssetId, // null for an imported precedent
      actorId: reviewer.id,
      type: "precedent_revoked",
      payload: { precedentId, text: revoked.exampleText, reason, assetsAffected: assetIds },
    });
  });
  revalidatePath(back);
}

// ---------------------------------------------------------------- AI pass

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
  const status = effectiveAiStatus(run);
  const claimable = run.llmStatus === "pending" || (status === "unavailable" && (retry || run.llmStatus === "running"));
  if (!claimable) return;
  const [claimed] = await db
    .update(checkRuns)
    .set({ llmStatus: "running", startedAt: new Date(), error: null })
    .where(and(eq(checkRuns.id, run.id), eq(checkRuns.llmStatus, run.llmStatus)))
    .returning({ id: checkRuns.id });
  if (!claimed) return;

  const refresh = () => {
    revalidatePath(`/assets/${row.asset.id}`);
    revalidatePath(`/review/${row.asset.id}`);
  };
  const finish = async (values: Partial<typeof checkRuns.$inferInsert>) => {
    await db.update(checkRuns).set(values).where(and(eq(checkRuns.id, run.id), eq(checkRuns.llmStatus, "running")));
    refresh();
  };

  try {
    // The prompt marks sentences that effectively need review as [NEW]: a
    // sentence whose precedent was revoked counts as new.
    const [claimRows, fixedRows, assessments] = await Promise.all([
      db.select().from(claims).where(eq(claims.versionId, versionId)),
      db.select().from(findings).where(and(eq(findings.versionId, versionId), eq(findings.source, "fixed"))),
      assessVersions(db, [versionId]),
    ]);
    const effective = new Map((assessments.get(versionId)?.claims ?? []).map((c) => [c.id, c.match]));
    const ordered = claimRows.sort((a, b) => a.idx - b.idx);
    const sentences = ordered.map((c) => ({ start: c.spanStart, end: c.spanEnd, text: c.text, isNew: (effective.get(c.id) ?? c.match) !== "matched" }));
    const ip = await clientIp();
    const result = await judge(
      {
        product: row.asset.product,
        channel: row.asset.channel,
        submitterType: row.submitterType ?? "in_house",
        alreadyFlagged: [...new Set(fixedRows.map((f) => f.ruleId))],
        sentences: sentences.map((s) => ({ text: s.text, isNew: s.isNew })),
      },
      // Limits apply only to real model calls, not to cached answers.
      () => takeLlmBudget(ip),
    );
    if (result.status === "unavailable") {
      return await finish({ llmStatus: "unavailable", error: result.error, model: result.model, latencyMs: result.latencyMs });
    }

    const anchored = anchorFindings(row.version.contentText, sentences, result.findings, Number(process.env.LLM_MIN_CONFIDENCE ?? 0.6));
    // Don't repeat what a fixed rule already flagged on the same text.
    const fresh = anchored.findings.filter(
      (f) => !fixedRows.some((x) => overlaps({ start: x.spanStart, end: x.spanEnd }, { start: f.start!, end: f.end! })),
    );
    await db.transaction(async (tx) => {
      const asset = await lockAsset(tx, row.asset.id);
      // Discard the result if the copy changed while the model was thinking, a
      // newer check replaced this run, or the version was decided meanwhile.
      const [now] = await tx.select({ contentHash: versions.contentHash }).from(versions).where(eq(versions.id, versionId));
      const latest = await latestCheckRun(tx, versionId);
      const [decided] = await tx.select({ id: decisions.id }).from(decisions).where(eq(decisions.versionId, versionId));
      if (!asset || !now || now.contentHash !== row.version.contentHash || latest?.id !== run.id || latest.llmStatus !== "running") return;
      if (decided) {
        await tx.update(checkRuns).set({ llmStatus: "skipped" }).where(eq(checkRuns.id, run.id));
        return;
      }
      await tx.delete(findings).where(and(eq(findings.versionId, versionId), eq(findings.source, "llm")));
      if (fresh.length) {
        await tx.insert(findings).values(
          fresh.map((f) => ({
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
          findings: fresh.length,
          duplicatesOfRuleFindings: anchored.findings.length - fresh.length,
          unanchoredDropped: anchored.unanchoredDropped,
          lowConfidenceDropped: anchored.lowConfidenceDropped,
        },
      });
    });
    refresh();
  } catch (err) {
    // Never leave a run stuck in "running": record the failure so the page
    // shows a Retry button instead of spinning.
    console.error("AI pass failed:", (err as Error)?.name ?? "error");
    await finish({ llmStatus: "unavailable", error: "provider_error" }).catch(() => undefined);
  }
}

// ---------------------------------------------------------------- importing approved copy

export type ImportState =
  | { error?: string; imported?: number; skipped?: { text: string; reason: string }[]; values?: Record<string, string> }
  | undefined;

const importSchema = z.object({
  product: z.enum(PRODUCTS, { error: "Pick a product." }),
  channel: z.enum(CHANNELS, { error: "Pick a channel." }),
  note: z
    .string({ error: "Say where this approval is recorded, e.g. \"Excel tracker, rows 101-118\"." })
    .trim()
    .min(3, "Say where this approval is recorded, e.g. \"Excel tracker, rows 101-118\".")
    .max(200)
    .refine(noControlChars, "Remove the control characters from the note."),
  text: contentField,
});

// Adds copy approved before this tool existed to the library. Every sentence is
// checked like an approval would be; only clean, complete sentences go in.
export async function importApprovedCopy(_prev: ImportState, formData: FormData): Promise<ImportState> {
  const reviewer = await getCurrentUser();
  if (!reviewer || reviewer.role !== "reviewer") return { error: "Only compliance reviewers can import approved copy." };
  const fields = Object.fromEntries([...formData.entries()].filter(([, v]) => typeof v === "string")) as Record<string, string>;
  const parsed = importSchema.safeParse(fields);
  if (!parsed.success) return { error: parsed.error.issues[0].message, values: fields };
  const { product, channel, note, text } = parsed.data;

  const [index, revoked] = await Promise.all([loadPrecedentIndex(product, channel), loadRevokedHashes(product, channel)]);
  const plan = planImport(text, { product, channel }, index, revoked);
  const toImport = plan.filter((o) => o.result === "import").map((o) => o.sentence);
  let added: { id: number; exactHash: string; text: string }[] = [];
  let result: ImportState = undefined;
  await getDb().transaction(async (tx) => {
    if (toImport.length) {
      const rows = await tx
        .insert(precedents)
        .values(
          toImport.map((c) => ({
            exactHash: c.exactHash,
            templateHash: c.templateHash,
            product,
            channelGroup: channelGroupOf(channel),
            rateSheetVersion: RATE_SHEET_VERSION,
            exampleText: c.text,
            origin: "import" as const,
            importNote: note,
            approvedBy: reviewer.id,
          })),
        )
        .onConflictDoNothing({ target: precedents.exactHash, where: isNull(precedents.revokedAt) })
        .returning({ id: precedents.id, exactHash: precedents.exactHash, text: precedents.exampleText });
      added = rows;
    }
    // A sentence another reviewer added a moment ago is skipped by the insert;
    // say so rather than dropping it silently.
    const addedHashes = new Set(added.map((r) => r.exactHash));
    const raced = toImport.filter((c) => !addedHashes.has(c.exactHash));
    const skipped = [
      ...plan.flatMap((o) => (o.result === "skip" ? [{ text: o.sentence.text, reason: o.reason }] : [])),
      ...raced.map((c) => ({ text: c.text, reason: "Added to the library by someone else just now" })),
    ];
    // The log records exactly what went in and what didn't.
    await logAudit(tx, {
      actorId: reviewer.id,
      type: "precedents_imported",
      payload: { product, channel, note, imported: added.map((r) => ({ precedentId: r.id, text: r.text })), skipped },
    });
    result = { imported: added.length, skipped };
  });
  revalidatePath("/precedents");
  return result;
}

// Claim an item so other reviewers know it's taken (or take it over, logged).
export async function claimAsset(formData: FormData) {
  const reviewer = await requireReviewer();
  const assetId = parseId(formData.get("assetId"));
  const release = formData.get("release") === "1";
  if (!assetId) redirect("/queue");
  try {
    await getDb().transaction(async (tx) => {
      const asset = await lockAsset(tx, assetId);
      if (!asset || asset.status !== "in_review") throw new ActionError("not-claimable");
      if (release) {
        if (asset.claimedBy !== reviewer.id) return;
        await tx.update(assets).set({ claimedBy: null, claimedAt: null }).where(eq(assets.id, asset.id));
        await logAudit(tx, { assetId: asset.id, actorId: reviewer.id, type: "claim_released" });
        return;
      }
      if (asset.claimedBy === reviewer.id) return;
      await tx.update(assets).set({ claimedBy: reviewer.id, claimedAt: new Date() }).where(eq(assets.id, asset.id));
      await logAudit(tx, {
        assetId: asset.id,
        actorId: reviewer.id,
        type: asset.claimedBy ? "claim_taken_over" : "claimed",
        payload: asset.claimedBy ? { from: asset.claimedBy } : {},
      });
    });
  } catch (err) {
    if (err instanceof ActionError) redirect(`/review/${assetId}?error=${err.code}`);
    throw err;
  }
  redirect(formData.get("from") === "queue" ? "/queue" : `/review/${assetId}`);
}

// Approve several Fast lane items at once. Each item is decided in its own
// transaction and must pass the same gates as a single approval, re-checked
// now: still Fast lane (an exact resend of an approved version, no findings),
// not the reviewer's own work, AI review finished, not claimed by someone else.
// Fast lane copy is already approved, so no new precedents are stored.
export async function approveFastLane(formData: FormData) {
  const reviewer = await requireReviewer();
  const ids = [...new Set(formData.getAll("assetId").map((v) => parseId(v)).filter((v): v is number => v !== null))]
    .sort((a, b) => a - b)
    .slice(0, 50);
  let approved = 0;
  let skipped = 0;
  for (const assetId of ids) {
    try {
      await getDb().transaction(async (tx) => {
        const asset = await lockAsset(tx, assetId);
        if (!asset || (asset.claimedBy && asset.claimedBy !== reviewer.id)) throw new ActionError("claimed-by-other");
        const version = await latestVersion(tx, asset.id);
        if (!version) throw new ActionError("not-submitted");
        const versionFindings = await tx.select().from(findings).where(eq(findings.versionId, version.id));
        const assessment = (await assessVersions(tx, [version.id])).get(version.id);
        if (!assessment?.fastLane) throw new ActionError("matches-changed");
        const blockers = approvalBlockers({
          reviewerId: reviewer.id,
          submitterId: asset.submitterId,
          status: asset.status,
          versionSubmitted: Boolean(version.submittedAt),
          findings: versionFindings,
          aiStatus: effectiveAiStatus(await latestCheckRun(tx, version.id)),
        });
        if (blockers.length) throw new ActionError(blockers[0].code);
        const note = "Approved from the Fast lane: an exact resend of an approved version.";
        await tx.insert(decisions).values({
          assetId: asset.id,
          versionId: version.id,
          contentHash: version.contentHash,
          reviewerId: reviewer.id,
          decision: "approved",
          note,
        });
        await tx
          .update(assets)
          .set({ status: "approved", hasUpdateForSubmitter: true, claimedBy: null, claimedAt: null, updatedAt: new Date() })
          .where(eq(assets.id, asset.id));
        await recomputeAsset(tx, asset.id);
        await notifyDecision(tx, {
          asset,
          versionNo: version.versionNo,
          reviewerName: reviewer.name,
          decision: "approved",
          note,
          findings: [],
          precedentsCreated: 0,
        });
        await logAudit(tx, {
          assetId: asset.id,
          actorId: reviewer.id,
          type: "approved",
          payload: { versionNo: version.versionNo, contentHash: version.contentHash, note, precedentsCreated: 0, batch: true },
        });
      });
      approved++;
    } catch (err) {
      if (!(err instanceof ActionError)) throw err;
      skipped++;
    }
  }
  redirect(`/queue?batchApproved=${approved}&batchSkipped=${skipped}`);
}

// "Seen" records, written after a page is actually shown (see RecordView), never
// during render: a background prefetch would otherwise count as a visit. Each
// kind is re-checked against the caller like any other action.
const viewSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("inbox") }),
  z.object({ kind: z.literal("feedback"), assetId: z.number().int().positive() }),
  z.object({ kind: z.literal("review-open"), assetId: z.number().int().positive(), versionId: z.number().int().positive() }),
]);
export type ViewInput = z.infer<typeof viewSchema>;

export async function recordView(raw: ViewInput) {
  const user = await getCurrentUser();
  const input = viewSchema.safeParse(raw);
  if (!user || !input.success) return;
  const view = input.data;
  if (view.kind === "inbox") {
    await markAllRead(user.id);
    return;
  }
  if (view.kind === "feedback") {
    if (user.role !== "submitter") return;
    await getDb()
      .update(assets)
      .set({ hasUpdateForSubmitter: false })
      .where(and(eq(assets.id, view.assetId), eq(assets.submitterId, user.id), eq(assets.hasUpdateForSubmitter, true)));
    return;
  }
  if (user.role !== "reviewer") return;
  // Only the latest submitted version of an item in review counts as opened.
  const [asset] = await getDb().select({ status: assets.status }).from(assets).where(eq(assets.id, view.assetId));
  if (asset?.status !== "in_review") return;
  const [latest] = await getDb()
    .select({ id: versions.id })
    .from(versions)
    .where(and(eq(versions.assetId, view.assetId), isNotNull(versions.submittedAt)))
    .orderBy(desc(versions.versionNo))
    .limit(1);
  if (latest?.id !== view.versionId) return;
  await recordReviewOpen(view.assetId, view.versionId, user.id);
}

// The inbox's "Mark all as read" button (also works without JavaScript).
export async function markInboxRead() {
  const user = await getCurrentUser();
  if (!user) redirect("/");
  await markAllRead(user.id);
  redirect("/inbox");
}

