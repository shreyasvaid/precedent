import type { Metadata } from "next";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/PageSkeleton";
import { asc } from "drizzle-orm";
import { connection } from "next/server";
import { choosePersona } from "@/app/actions";
import { getDb } from "@/db/client";
import { users } from "@/db/schema";
import { getCurrentUser } from "@/lib/session";
import { cx } from "@/components/ui";

async function HomeContent() {
  await connection(); // per request: reads the database and the persona cookie
  const [people, current] = await Promise.all([getDb().select().from(users).orderBy(asc(users.id)), getCurrentUser()]);
  const groups = [
    { label: "Submit ads", hint: "Marketers and affiliate managers", people: people.filter((p) => p.role === "submitter") },
    { label: "Review ads", hint: "Compliance analysts", people: people.filter((p) => p.role === "reviewer") },
  ];
  return (
    <main className="mx-auto max-w-3xl px-6 py-12">
      <h1 className="text-2xl font-semibold">Precedent</h1>
      <p className="mt-3 text-[15px] leading-7 text-slate-700">
        ClearPath&apos;s marketing compliance review, without the spreadsheet and the email threads. Marketers run a
        pre-flight check that catches predictable mistakes before compliance sees the ad. Sentences a reviewer approves can
        be remembered, so the next variant shows reviewers what&apos;s new at a glance.
      </p>
      <p className="mt-3 text-sm text-slate-500">
        This is a demo with fictional data. Pick a persona to continue; there&apos;s no real login.
      </p>

      <div className="mt-8 space-y-6">
        {groups.map((g) => (
          <section key={g.label}>
            <h2 className="text-sm font-semibold text-slate-900">
              {g.label} <span className="font-normal text-slate-500">· {g.hint}</span>
            </h2>
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              {g.people.map((p) => (
                <form key={p.id} action={choosePersona}>
                  <input type="hidden" name="userId" value={p.id} />
                  <button
                    className={cx(
                      "w-full rounded-md border bg-white px-3 py-2.5 text-left hover:border-teal-600",
                      current?.id === p.id ? "border-teal-600 ring-1 ring-teal-600" : "border-slate-200",
                    )}
                  >
                    <span className="block text-sm font-medium text-slate-900">{p.name}</span>
                    <span className="block text-xs text-slate-500">
                      {p.title}
                      {p.affiliatePartners?.length ? ` · ${p.affiliatePartners.join(", ")}` : ""}
                    </span>
                  </button>
                </form>
              ))}
            </div>
          </section>
        ))}
      </div>
    </main>
  );
}

export const metadata: Metadata = { title: "Precedent · Pick a persona" };

// The page itself renders instantly with a placeholder; its data-reading part
// streams in behind a Suspense boundary close to the data (Next 16 instant
// navigations: a client navigation shows the fallback at once).
export default function Home() {
  return (
    <Suspense fallback={<PageSkeleton title="Precedent" />}>
      <HomeContent />
    </Suspense>
  );
}
