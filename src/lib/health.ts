import { sql } from "drizzle-orm";
import { getDb } from "@/db/client";

export type DbHealth = { ok: true; serverTime: string } | { ok: false; error: string };

export async function checkDb(): Promise<DbHealth> {
  try {
    const result = await getDb().execute<{ now: string }>(sql`select now()::text as now`);
    return { ok: true, serverTime: result.rows[0].now };
  } catch (err) {
    // Don't leak connection details to the page.
    console.error("DB health check failed", err instanceof Error ? err.message : err);
    return { ok: false, error: "Database unreachable" };
  }
}
