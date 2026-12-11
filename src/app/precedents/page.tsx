import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/PageSkeleton";
import { ImportForm } from "@/components/ImportForm";
import { RevokeForm } from "@/components/ReviewControls";
import { button, cx } from "@/components/ui";
import { PRODUCT_LABELS, PRODUCTS, type Product } from "@/config/products";
import { listPrecedents } from "@/lib/library";
import { reviewErrorMessage } from "@/lib/review";
import { requireUser } from "@/lib/session";

const dateFmt = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric" });
const GROUP_LABELS: Record<string, string> = { email: "Email", sms: "SMS", ads: "Ads (social, display, search)", web: "Web (landing, affiliate pages)" };

async function PrecedentsContent({ searchParams }: PageProps<"/precedents">) {
  await requireUser("reviewer");
  const params = await searchParams;
  const product = PRODUCTS.find((p) => p === params.product) as Product | undefined;
  const rows = await listPrecedents(product);
  const live = rows.filter((r) => !r.revokedAt && !r.outdated).length;
  const error = reviewErrorMessage(params.error);

  return (
    <main className="mx-auto max-w-6xl px-6 py-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-lg font-semibold">
            Precedent library <span className="font-normal text-slate-600">({live} live)</span>
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-slate-600">
            Sentences compliance has approved. A new submission that reuses one shows it as approved before, so reviewers
            focus on what&apos;s new. Each one applies to its product and channel group under the current rate sheet.
          </p>
        </div>
        <div className="flex gap-2">
          <a href="/api/export/decisions" download className={button.secondary}>
            Decisions CSV
          </a>
          <a href="/api/export/audit" download className={button.secondary}>
            Audit log CSV
          </a>
        </div>
      </div>
      {error && (
        <p role="alert" className="mt-3 rounded-md bg-red-50 p-2 text-sm text-red-800">
          {error}
        </p>
      )}

      <details className="mt-5 rounded-md border border-slate-200 bg-white p-4">
        <summary className="cursor-pointer text-sm font-semibold">Import previously approved copy</summary>
        <p className="mt-2 text-sm text-slate-600">
          For copy approved before this tool, e.g. from the Excel tracker. Every sentence is checked first: only complete
          sentences that no rule flags are added, and the import is logged.
        </p>
        <div className="mt-3">
          <ImportForm />
        </div>
      </details>

      <nav className="mt-5 flex flex-wrap gap-2 text-sm" aria-label="Filter by product">
        <Link href="/precedents" className={cx("rounded px-2 py-1", !product ? "bg-slate-800 text-white" : "bg-white text-slate-700 ring-1 ring-slate-200")}>
          All
        </Link>
        {PRODUCTS.map((p) => (
          <Link key={p} href={`/precedents?product=${p}`} className={cx("rounded px-2 py-1", product === p ? "bg-slate-800 text-white" : "bg-white text-slate-700 ring-1 ring-slate-200")}>
            {PRODUCT_LABELS[p]}
          </Link>
        ))}
      </nav>

      {rows.length === 0 ? (
        <p className="mt-6 text-sm text-slate-600">No precedents yet. They&apos;re created when a reviewer approves an asset, or by importing approved copy.</p>
      ) : (
        <table className="mt-4 w-full overflow-hidden rounded-md border border-slate-200 bg-white text-sm">
          <thead className="bg-slate-50 text-left text-xs text-slate-600">
            <tr>
              <th className="px-3 py-2 font-medium">Sentence</th>
              <th className="px-3 py-2 font-medium">Applies to</th>
              <th className="px-3 py-2 font-medium">Approved</th>
              <th className="px-3 py-2 font-medium">Reused in</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map((r) => (
              <tr key={r.id} className={cx(r.revokedAt && "bg-slate-50")}>
                <td className="px-3 py-2 align-top">
                  <p className={cx(r.revokedAt ? "text-slate-500 line-through" : "text-slate-900")}>{r.text}</p>
                  {r.outdated && !r.revokedAt && <p className="text-xs text-amber-800">Inactive: approved under an older rate sheet.</p>}
                  {r.revokedAt ? (
                    <p className="text-xs text-red-800">
                      Revoked {dateFmt.format(r.revokedAt)} by {r.revokerName}: {r.revokeReason}
                    </p>
                  ) : (
                    <RevokeForm precedentId={r.id} from="precedents" />
                  )}
                </td>
                <td className="px-3 py-2 align-top text-xs text-slate-600">
                  {PRODUCT_LABELS[r.product]}
                  <br />
                  {GROUP_LABELS[r.channelGroup] ?? r.channelGroup}
                </td>
                <td className="px-3 py-2 align-top text-xs text-slate-600">
                  {dateFmt.format(r.approvedAt)} by {r.approverName}
                  <br />
                  {r.origin === "import" ? (
                    <span>Imported: {r.importNote}</span>
                  ) : r.sourceAssetId ? (
                    <Link href={`/review/${r.sourceAssetId}`} className="text-teal-700 hover:underline">
                      in &ldquo;{r.sourceTitle}&rdquo;
                    </Link>
                  ) : null}
                </td>
                <td className="px-3 py-2 align-top tabular-nums text-slate-700">
                  {r.reuses} asset{r.reuses === 1 ? "" : "s"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </main>
  );
}

export const metadata: Metadata = { title: "Precedent library · Precedent" };

export default function PrecedentsPage(props: PageProps<"/precedents">) {
  return (
    <Suspense fallback={<PageSkeleton title="Precedent library" />}>
      <PrecedentsContent {...props} />
    </Suspense>
  );
}
