// Writes and reads notifications. They're written in the same transaction as the
// event they describe, so a decision and its email can't disagree.
import { and, count, desc, eq, isNull } from "drizzle-orm";
import { getDb, type Tx } from "@/db/client";
import { assets, decisions, notifications, users } from "@/db/schema";
import { decisionEmail, resubmittedEmail } from "@/lib/emails";

type Finding = { ruleId: string; quote: string | null; suggestedFix: string | null; reviewerStatus: string };

export async function notifyDecision(
  tx: Tx,
  input: {
    asset: { id: number; title: string; submitterId: number };
    versionNo: number;
    reviewerName: string;
    decision: "approved" | "changes_requested";
    note: string | null;
    findings: Finding[];
    precedentsCreated: number;
    at?: Date;
  },
) {
  const [submitter] = await tx.select({ name: users.name }).from(users).where(eq(users.id, input.asset.submitterId));
  const email = decisionEmail({
    decision: input.decision,
    assetTitle: input.asset.title,
    versionNo: input.versionNo,
    submitterName: submitter?.name ?? "there",
    reviewerName: input.reviewerName,
    note: input.note,
    acceptedFindings: input.findings.filter((f) => f.reviewerStatus === "accepted"),
    precedentsCreated: input.precedentsCreated,
  });
  await tx.insert(notifications).values({
    recipientId: input.asset.submitterId,
    assetId: input.asset.id,
    kind: input.decision,
    ...email,
    ...(input.at ? { createdAt: input.at } : {}),
  });
}

// A resubmission goes back to the reviewer who asked for the changes.
export async function notifyResubmitted(
  tx: Tx,
  input: { asset: { id: number; title: string }; versionNo: number; submitterName: string; at?: Date },
) {
  const [last] = await tx
    .select({ reviewerId: decisions.reviewerId, reviewerName: users.name })
    .from(decisions)
    .innerJoin(users, eq(users.id, decisions.reviewerId))
    .where(and(eq(decisions.assetId, input.asset.id), eq(decisions.decision, "changes_requested")))
    .orderBy(desc(decisions.createdAt))
    .limit(1);
  if (!last) return;
  const email = resubmittedEmail({
    assetTitle: input.asset.title,
    versionNo: input.versionNo,
    submitterName: input.submitterName,
    reviewerName: last.reviewerName,
  });
  await tx.insert(notifications).values({
    recipientId: last.reviewerId,
    assetId: input.asset.id,
    kind: "resubmitted",
    ...email,
    ...(input.at ? { createdAt: input.at } : {}),
  });
}

export async function listInbox(userId: number) {
  return getDb()
    .select({
      id: notifications.id,
      kind: notifications.kind,
      subject: notifications.subject,
      body: notifications.body,
      createdAt: notifications.createdAt,
      readAt: notifications.readAt,
      assetId: notifications.assetId,
      assetTitle: assets.title,
    })
    .from(notifications)
    .innerJoin(assets, eq(assets.id, notifications.assetId))
    .where(eq(notifications.recipientId, userId))
    .orderBy(desc(notifications.createdAt), desc(notifications.id))
    .limit(100);
}

export async function unreadCount(userId: number) {
  const [row] = await getDb()
    .select({ n: count() })
    .from(notifications)
    .where(and(eq(notifications.recipientId, userId), isNull(notifications.readAt)));
  return row?.n ?? 0;
}

export async function markAllRead(userId: number) {
  await getDb()
    .update(notifications)
    .set({ readAt: new Date() })
    .where(and(eq(notifications.recipientId, userId), isNull(notifications.readAt)));
}
