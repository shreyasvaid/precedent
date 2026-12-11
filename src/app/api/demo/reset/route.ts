// Resets the live demo: wipes the database and loads the demo seed. For the
// project owner and the nightly schedule only: requires DEMO_RESET_TOKEN (the
// owner) or CRON_SECRET (sent by Vercel Schedules, see vercel.json) as a bearer
// token, compared in constant time. Uses the owner connection, because TRUNCATE needs the table
// owner; the app's everyday connection can't do this.
//   curl -X POST -H "Authorization: Bearer $DEMO_RESET_TOKEN" https://<host>/api/demo/reset
import { timingSafeEqual } from "node:crypto";
import { getOwnerDb } from "@/db/client";
import { seedDemo } from "@/db/demo-seed";

export const maxDuration = 60;

function matches(given: string, expected: string | undefined): boolean {
  if (!expected || expected.length < 16) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

function tokenMatches(given: string | null): boolean {
  if (!given) return false;
  return matches(given, process.env.DEMO_RESET_TOKEN) || matches(given, process.env.CRON_SECRET);
}

export async function POST(request: Request) {
  const token = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? null;
  if (!tokenMatches(token)) {
    return Response.json({ error: "Not authorized" }, { status: 401, headers: { "Cache-Control": "no-store" } });
  }
  const started = Date.now();
  const result = await seedDemo(getOwnerDb());
  return Response.json({ ok: true, ...result, seconds: (Date.now() - started) / 1000 }, { headers: { "Cache-Control": "no-store" } });
}
