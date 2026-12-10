import { auditEvents } from "@/db/schema";
import type { getDb } from "@/db/client";

type Db = ReturnType<typeof getDb>;
type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

// Append-only: the table rejects UPDATE/DELETE at the database level.
export async function logAudit(
  db: Db | Tx,
  event: { assetId?: number | null; actorId?: number | null; type: string; payload?: Record<string, unknown> },
) {
  await db.insert(auditEvents).values({
    assetId: event.assetId ?? null,
    actorId: event.actorId ?? null,
    type: event.type,
    payload: event.payload ?? {},
  });
}
