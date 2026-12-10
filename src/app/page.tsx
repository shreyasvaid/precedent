import { Suspense } from "react";
import { connection } from "next/server";
import { checkDb } from "@/lib/health";

async function DbStatus() {
  await connection(); // run per request, not at build time
  const health = await checkDb();
  return health.ok ? (
    <p className="text-sm text-emerald-700">Database connected · server time {health.serverTime}</p>
  ) : (
    <p className="text-sm text-red-700">{health.error}</p>
  );
}

export default function Home() {
  return (
    <main className="mx-auto max-w-2xl px-6 py-16">
      <h1 className="text-2xl font-semibold text-slate-900">Precedent</h1>
      <p className="mt-2 text-slate-600">
        Marketing compliance review for ClearPath Financial. Reviewers only read what&apos;s new.
      </p>
      <div className="mt-8 rounded border border-slate-200 p-4">
        <Suspense fallback={<p className="text-sm text-slate-500">Checking database…</p>}>
          <DbStatus />
        </Suspense>
      </div>
    </main>
  );
}
