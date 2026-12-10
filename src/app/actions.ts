"use server";

// Every action re-checks who is calling: server actions are reachable by a
// direct POST, not only through the UI.
import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { CHANNELS, PRODUCTS } from "@/config/products";
import { getDb } from "@/db/client";
import { assets, users, versions } from "@/db/schema";
import { logAudit } from "@/lib/audit";
import { latestVersion, recomputeAsset, saveCheck } from "@/lib/assets";
import { contentHash } from "@/lib/claims";
import { loadPrecedentIndex, preflight } from "@/lib/preflight";
import { encodeSession, getCurrentUser, SESSION_COOKIE } from "@/lib/session";

export type FormState = { error?: string; fieldErrors?: Record<string, string> } | undefined;

const MAX_CONTENT = Number(process.env.MAX_CONTENT_CHARS ?? 8000);

export async function choosePersona(formData: FormData) {
  const userId = Number(formData.get("userId"));
  const [user] = Number.isInteger(userId) ? await getDb().select().from(users).where(eq(users.id, userId)) : [];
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

const contentField = z
  .string()
  .trim()
  .min(1, "Paste the ad copy to check.")
  .max(MAX_CONTENT, `Keep it under ${MAX_CONTENT.toLocaleString()} characters.`);

const newAssetSchema = z.object({
  title: z.string().trim().min(1, "Give the asset a title.").max(120),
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
      .values({
        title: input.title,
        product: input.product,
        channel: input.channel,
        submitterId: user.id,
        affiliatePartner,
      })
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

async function ownedEditableAsset(assetId: number) {
  const user = await getCurrentUser();
  if (!user || user.role !== "submitter") return { error: "Pick a submitter persona first." } as const;
  const [asset] = await getDb()
    .select()
    .from(assets)
    .where(and(eq(assets.id, assetId), eq(assets.submitterId, user.id)));
  if (!asset) return { error: "Asset not found." } as const;
  if (asset.status !== "draft" && asset.status !== "changes_requested") {
    return { error: "This asset is with a reviewer and can't be edited right now." } as const;
  }
  return { user, asset } as const;
}

// Edit the copy and run the check again. Before submission the draft version is
// updated in place; after "request changes" the first edit starts a new version.
export async function recheck(_prev: FormState, formData: FormData): Promise<FormState> {
  const assetId = Number(formData.get("assetId"));
  const owned = await ownedEditableAsset(assetId);
  if ("error" in owned) return { error: owned.error };
  const { user, asset } = owned;

  const content = contentField.safeParse(formData.get("content"));
  if (!content.success) return { fieldErrors: { content: content.error.issues[0].message } };

  const index = await loadPrecedentIndex(asset.product, asset.channel);
  const result = preflight(
    { text: content.data, product: asset.product, channel: asset.channel, submitterType: user.submitterType ?? "in_house" },
    index,
  );

  await getDb().transaction(async (tx) => {
    const current = await latestVersion(tx, asset.id);
    let versionId: number;
    let versionNo: number;
    if (current && !current.submittedAt) {
      await tx
        .update(versions)
        .set({ contentText: content.data, contentHash: contentHash(content.data) })
        .where(eq(versions.id, current.id));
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
    await logAudit(tx, {
      assetId: asset.id,
      actorId: user.id,
      type: "check_run",
      payload: { versionNo, findings: result.findings.length },
    });
  });
  revalidatePath(`/assets/${asset.id}`);
  return undefined;
}

export async function submitForReview(formData: FormData) {
  const assetId = Number(formData.get("assetId"));
  const owned = await ownedEditableAsset(assetId);
  if ("error" in owned) redirect(`/assets/${assetId}`);
  const { user, asset } = owned;

  await getDb().transaction(async (tx) => {
    const current = await latestVersion(tx, asset.id);
    // Nothing new to send: after "request changes" the submitter must edit first.
    if (!current || current.submittedAt) return;
    const now = new Date();
    await tx.update(versions).set({ submittedAt: now }).where(eq(versions.id, current.id));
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
  redirect(`/assets/${asset.id}`);
}
