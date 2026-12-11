import type { Metadata } from "next";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/PageSkeleton";
import Link from "next/link";
import { AssetMeta, button, StatusBadge, timeAgo } from "@/components/ui";
import { listAssetsForSubmitter } from "@/lib/assets";
import { requireUser } from "@/lib/session";

async function MyAssetsContent() {
  const user = await requireUser("submitter");
  const rows = await listAssetsForSubmitter(user.id);
  return (
    <main className="mx-auto max-w-6xl px-6 py-8">
      <div className="flex items-center justify-between">
        <h1 className="text-lg font-semibold">My submissions</h1>
        <Link href="/submit" className={button.primary}>
          New submission
        </Link>
      </div>
      {rows.length === 0 ? (
        <p className="mt-6 text-sm text-slate-600">Nothing yet. Start a new submission to run a pre-flight check.</p>
      ) : (
        <table className="mt-4 w-full overflow-hidden rounded-md border border-slate-200 bg-white text-sm">
          <thead className="bg-slate-50 text-left text-xs text-slate-500">
            <tr>
              <th className="px-3 py-2 font-medium">Asset</th>
              <th className="px-3 py-2 font-medium">Status</th>
              <th className="px-3 py-2 font-medium">Version</th>
              <th className="px-3 py-2 font-medium">Open findings</th>
              <th className="px-3 py-2 font-medium">Updated</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map((a) => (
              <tr key={a.id} className="hover:bg-slate-50">
                <td className="px-3 py-2">
                  <Link href={`/assets/${a.id}`} className="font-medium text-slate-900 hover:underline">
                    {a.title}
                  </Link>
                  {a.hasUpdateForSubmitter && (
                    <span className="ml-2 rounded bg-teal-700 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                      New feedback
                    </span>
                  )}
                  <div>
                    <AssetMeta product={a.product} channel={a.channel} partner={a.affiliatePartner} />
                  </div>
                </td>
                <td className="px-3 py-2">
                  <StatusBadge status={a.status} />
                </td>
                <td className="px-3 py-2 text-slate-600">v{a.versionNo}</td>
                <td className="px-3 py-2 text-slate-600">
                  {a.openFindings}
                  {a.openBlockers > 0 && <span className="text-red-700"> ({a.openBlockers} blocker{a.openBlockers > 1 ? "s" : ""})</span>}
                </td>
                <td className="px-3 py-2 text-slate-500">{timeAgo(a.updatedAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </main>
  );
}

export const metadata: Metadata = { title: "My submissions · Precedent" };

// The page itself renders instantly with a placeholder; its data-reading part
// streams in behind a Suspense boundary close to the data (Next 16 instant
// navigations: a client navigation shows the fallback at once).
export default function MyAssetsPage() {
  return (
    <Suspense fallback={<PageSkeleton title="My submissions" />}>
      <MyAssetsContent />
    </Suspense>
  );
}
