// Resets the live demo: wipes the database and loads the demo seed. For the
// project owner only: requires DEMO_RESET_TOKEN as a bearer token (compared in
// constant time). Uses the owner connection, because TRUNCATE needs the table
// owner; the app's everyday connection can't do this.
//   curl -X POST -H "Authorization: Bearer $DEMO_RESET_TOKEN" https://<host>/api/demo/reset
import { timingSafeEqual } from "node:crypto";
import { getOwnerDb } from "@/db/client";
import { seedDemo } from "@/db/demo-seed";

export const maxDuration = 60;

function tokenMatches(given: string | null): boolean {
  const expected = process.env.DEMO_RESET_TOKEN;
  if (!expected || !given) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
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
