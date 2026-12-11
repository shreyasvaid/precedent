// Fixed-window counters in Postgres: atomic increment-and-read in one statement,
// so concurrent requests can't both slip under the limit.
import { sql } from "drizzle-orm";
import { headers } from "next/headers";
import { getDb } from "@/db/client";
import { rateLimits } from "@/db/schema";

async function hit(key: string): Promise<number> {
  const [row] = await getDb()
    .insert(rateLimits)
    .values({ key, count: 1 })
    .onConflictDoUpdate({ target: rateLimits.key, set: { count: sql`${rateLimits.count} + 1` } })
    .returning({ count: rateLimits.count });
  return row.count;
}

// The caller's IP. On Vercel, x-real-ip and x-forwarded-for are set by the
// platform from the connection, so a client can't choose its own.
export async function clientIp(): Promise<string> {
  const h = await headers();
  return h.get("x-real-ip") ?? h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
}

export type LimitResult = { ok: true } | { ok: false; reason: "rate_limited" | "budget_exhausted" };

// Called once per AI request: per-IP per minute, all callers per minute (the
// provider quota is per API key, not per IP), and a daily budget.
export async function takeLlmBudget(ip: string): Promise<LimitResult> {
  const now = new Date();
  const minute = now.toISOString().slice(0, 16);
  const day = now.toISOString().slice(0, 10);
  const perIp = await hit(`ip:${ip}:${minute}`);
  if (perIp > Number(process.env.RATE_LIMIT_PER_MIN ?? 5)) return { ok: false, reason: "rate_limited" };
  const global = await hit(`llm:${minute}`);
  if (global > Number(process.env.LLM_GLOBAL_PER_MIN ?? 10)) return { ok: false, reason: "rate_limited" };
  const daily = await hit(`llm:day:${day}`);
  if (daily > Number(process.env.LLM_DAILY_BUDGET ?? 200)) return { ok: false, reason: "budget_exhausted" };
  return { ok: true };
}
