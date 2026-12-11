// The pre-flight check: fixed rules + precedent matching. The AI pass runs
// separately, after the page loads (runAiCheck in src/app/actions.ts).
// `preflight` is pure so it can be unit-tested; `loadPrecedentIndex` reads the DB.
import { and, eq, isNotNull, isNull } from "drizzle-orm";
import { RATE_SHEET_VERSION, type Channel, type Product, type SubmitterType } from "@/config/products";
import { getDb } from "@/db/client";
import { precedents } from "@/db/schema";
import { channelGroupOf, matchClaims, type MatchedClaim, type PrecedentIndex } from "@/lib/claims";
import { runFixedRules, type RuleFinding } from "@/rules";

export type PreflightInput = {
  text: string;
  product: Product;
  channel: Channel;
  submitterType: SubmitterType;
};

export type PreflightResult = {
  claims: MatchedClaim[];
  findings: RuleFinding[];
};

export function preflight(input: PreflightInput, index: PrecedentIndex): PreflightResult {
  // Rules run on the whole original text, matched sentences included: they're
  // cheap and catch document-level problems like a missing unsubscribe link.
  const findings = runFixedRules(input);
  const claims = matchClaims(input.text, { product: input.product, channelGroup: channelGroupOf(input.channel) }, index);
  return { claims, findings };
}

export async function loadPrecedentIndex(product: Product, channel: Channel): Promise<PrecedentIndex> {
  const rows = await getDb()
    .select({
      id: precedents.id,
      exactHash: precedents.exactHash,
      templateHash: precedents.templateHash,
      exampleText: precedents.exampleText,
    })
    .from(precedents)
    .where(
      and(
        eq(precedents.product, product),
        eq(precedents.channelGroup, channelGroupOf(channel)),
        eq(precedents.rateSheetVersion, RATE_SHEET_VERSION),
        isNull(precedents.revokedAt),
      ),
    );
  const index: PrecedentIndex = { byExact: new Map(), byTemplate: new Map() };
  for (const row of rows) {
    const ref = { id: row.id, exampleText: row.exampleText };
    index.byExact.set(row.exactHash, ref);
    if (!index.byTemplate.has(row.templateHash)) index.byTemplate.set(row.templateHash, ref);
  }
  return index;
}

// Does a finding's span overlap a sentence? Document-level findings (no span) don't.
export function overlaps(
  finding: { start: number | null; end: number | null },
  claim: { start: number; end: number },
): boolean {
  if (finding.start === null || finding.end === null) return false;
  return finding.start < claim.end && finding.end > claim.start;
}

// Sentences revoked from the library in this scope, with the reason: imports
// refuse to bring them back.
export async function loadRevokedHashes(product: Product, channel: Channel): Promise<Map<string, string>> {
  const rows = await getDb()
    .select({ exactHash: precedents.exactHash, reason: precedents.revokeReason })
    .from(precedents)
    .where(
      and(
        eq(precedents.product, product),
        eq(precedents.channelGroup, channelGroupOf(channel)),
        eq(precedents.rateSheetVersion, RATE_SHEET_VERSION),
        isNotNull(precedents.revokedAt),
      ),
    );
  return new Map(rows.map((r) => [r.exactHash, r.reason ?? "no reason given"]));
}
