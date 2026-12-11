// CSV exports for reviewers: the decisions log (what the Excel tracker used to
// hold) and the full audit log. Formula-safe for Excel (see src/lib/csv.ts).
import { asc, eq } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { getDb } from "@/db/client";
import { assets, auditEvents, decisions, users, versions } from "@/db/schema";
import { toCsv } from "@/lib/csv";
import { getCurrentUser } from "@/lib/session";

function csvResponse(name: string, body: string) {
  return new Response(body, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${name}-${new Date().toISOString().slice(0, 10)}.csv"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

export async function GET(_request: Request, ctx: RouteContext<"/api/export/[kind]">) {
  const user = await getCurrentUser();
  if (!user || user.role !== "reviewer") return new Response("Not found", { status: 404 });
  const { kind } = await ctx.params;
  const db = getDb();

  if (kind === "decisions") {
    const submitter = alias(users, "submitter");
    const reviewer = alias(users, "reviewer");
    const rows = await db
      // Only the columns the export needs (never the stored image bytes).
      .select({
        d: decisions,
        a: { id: assets.id, title: assets.title, product: assets.product, channel: assets.channel, affiliatePartner: assets.affiliatePartner },
        v: { versionNo: versions.versionNo, submittedAt: versions.submittedAt },
        submitter: submitter.name,
        reviewer: reviewer.name,
      })
      .from(decisions)
      .innerJoin(assets, eq(assets.id, decisions.assetId))
      .innerJoin(versions, eq(versions.id, decisions.versionId))
      .innerJoin(submitter, eq(submitter.id, assets.submitterId))
      .innerJoin(reviewer, eq(reviewer.id, decisions.reviewerId))
      .orderBy(asc(decisions.createdAt));
    return csvResponse(
      "precedent-decisions",
      toCsv(
        ["decided_at", "asset_id", "title", "product", "channel", "affiliate_partner", "submitter", "version", "submitted_at", "decision", "reviewer", "note", "content_hash"],
        rows.map((r) => [r.d.createdAt, r.a.id, r.a.title, r.a.product, r.a.channel, r.a.affiliatePartner, r.submitter, r.v.versionNo, r.v.submittedAt, r.d.decision, r.reviewer, r.d.note, r.d.contentHash]),
      ),
    );
  }

  if (kind === "audit") {
    const rows = await db
      .select({ e: auditEvents, actor: users.name })
      .from(auditEvents)
      .leftJoin(users, eq(users.id, auditEvents.actorId))
      .orderBy(asc(auditEvents.chainedAt), asc(auditEvents.id));
    return csvResponse(
      "precedent-audit-log",
      toCsv(
        ["at", "event_id", "asset_id", "actor", "type", "details", "prev_hash", "hash"],
        rows.map((r) => [r.e.createdAt, r.e.id, r.e.assetId, r.actor, r.e.type, JSON.stringify(r.e.payload), r.e.prevHash, r.e.hash]),
      ),
    );
  }

  return new Response("Not found", { status: 404 });
}
