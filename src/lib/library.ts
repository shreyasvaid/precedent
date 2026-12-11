// The precedent library as reviewers see it on /precedents.
import { and, desc, eq, sql, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { Product } from "@/config/products";
import { getDb } from "@/db/client";
import { assets, claims, precedents, users } from "@/db/schema";

export async function listPrecedents(product?: Product) {
  const approver = alias(users, "approver");
  const revoker = alias(users, "revoker");
  const filters: SQL[] = [];
  if (product) filters.push(eq(precedents.product, product));
  return getDb()
    .select({
      id: precedents.id,
      text: precedents.exampleText,
      product: precedents.product,
      channelGroup: precedents.channelGroup,
      origin: precedents.origin,
      importNote: precedents.importNote,
      sourceAssetId: precedents.sourceAssetId,
      sourceTitle: assets.title,
      approvedAt: precedents.approvedAt,
      approverName: approver.name,
      revokedAt: precedents.revokedAt,
      revokeReason: precedents.revokeReason,
      revokerName: revoker.name,
      // Sentences in other submissions that matched this precedent.
      reuses: sql<number>`(select count(*)::int from ${claims} c where c.precedent_id = ${precedents.id})`,
    })
    .from(precedents)
    .innerJoin(approver, eq(approver.id, precedents.approvedBy))
    .leftJoin(revoker, eq(revoker.id, precedents.revokedBy))
    .leftJoin(assets, eq(assets.id, precedents.sourceAssetId))
    .where(filters.length ? and(...filters) : undefined)
    .orderBy(sql`${precedents.revokedAt} is not null`, desc(precedents.approvedAt));
}
