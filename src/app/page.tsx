import type { Metadata } from "next";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/PageSkeleton";
import { asc, inArray } from "drizzle-orm";
import { connection } from "next/server";
import { choosePersona } from "@/app/actions";
import { getDb } from "@/db/client";
import { assets, users } from "@/db/schema";
import { getCurrentUser } from "@/lib/session";
import { cx } from "@/components/ui";

// Seeded demo assets the tour opens (the nightly reset restores them).
const TOUR_REUSE = "Spring savings email (long version)";
const TOUR_FAST_LANE = "Rates display ad (May resend)";

async function HomeContent() {
  await connection(); // per request: reads the database and the persona cookie
  const db = getDb();
  const [people, current, seeded] = await Promise.all([
    db.select().from(users).orderBy(asc(users.id)),
    getCurrentUser(),
    db
      .select({ id: assets.id, title: assets.title })
      .from(assets)
      .where(inArray(assets.title, [TOUR_REUSE, TOUR_FAST_LANE])),
  ]);
  const personId = (name: string) => people.find((p) => p.name === name)?.id;
  const assetPath = (title: string) => {
    const a = seeded.find((x) => x.title === title);
    return a ? `/review/${a.id}` : "/queue";
  };
  const tour = [
    {
      title: "See what a reviewer actually reads",
      body: "A 22-sentence email where 19 sentences were approved before: only 3 need reading.",
      as: "Jordan Lee",
      next: assetPath(TOUR_REUSE),
    },
    {
      title: "Clear an exact resend in seconds",
      body: "Fast lane: the same ad as one already approved, with the reason shown.",
      as: "Jordan Lee",
      next: assetPath(TOUR_FAST_LANE),
    },
    {
      title: "Catch mistakes before compliance sees them",
      body: "Paste an ad (or upload a banner) and get instant findings with suggested fixes.",
      as: "Maya Chen",
      next: "/submit",
    },
    {
      title: "Get feedback without the email chase",
      body: "The note and fix checklist a marketer receives when changes are requested.",
      as: "Diego Alvarez",
      next: "/inbox",
    },
  ].filter((t) => personId(t.as));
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
        This is a demo with fictional data and no real login: you act as one of the personas below. The demo data is
        restored every night.
      </p>

      <section className="mt-8 rounded-lg border border-teal-200 bg-teal-50/50 p-4" aria-labelledby="start-here">
        <h2 id="start-here" className="text-sm font-semibold text-slate-900">
          Start here <span className="font-normal text-slate-500">· a 5-minute tour; each step picks the right persona for you</span>
        </h2>
        <ol className="mt-3 grid gap-2 sm:grid-cols-2">
          {tour.map((t, i) => (
            <li key={t.title}>
              <form action={choosePersona} className="h-full">
                <input type="hidden" name="userId" value={personId(t.as)} />
                <input type="hidden" name="next" value={t.next} />
                <button className="h-full w-full rounded-md border border-slate-200 bg-white px-3 py-2.5 text-left hover:border-teal-600">
                  <span className="block text-sm font-medium text-slate-900">
                    {i + 1}. {t.title}
                  </span>
                  <span className="mt-0.5 block text-xs leading-5 text-slate-600">{t.body}</span>
                  <span className="mt-1 block text-xs text-teal-700">as {t.as} →</span>
                </button>
              </form>
            </li>
          ))}
        </ol>
      </section>

      <h2 className="mt-8 text-sm font-semibold text-slate-900">Or pick a persona and explore</h2>
      <div className="mt-3 space-y-6">
        {groups.map((g) => (
          <section key={g.label}>
            <h3 className="text-sm font-medium text-slate-900">
              {g.label} <span className="font-normal text-slate-500">· {g.hint}</span>
            </h3>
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
