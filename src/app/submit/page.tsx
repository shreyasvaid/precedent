import type { Metadata } from "next";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/PageSkeleton";
import { CheckedFor } from "@/components/FindingsList";
import { NewAssetForm } from "@/components/NewAssetForm";
import { MAX_IMAGE_BYTES } from "@/lib/image";
import { requireUser } from "@/lib/session";

async function SubmitContent() {
  const user = await requireUser("submitter");
  return (
    <main className="mx-auto max-w-6xl px-6 py-8">
      <h1 className="text-lg font-semibold">New submission</h1>
      <p className="mt-1 text-sm text-slate-600">
        The pre-flight check runs before anything reaches compliance. Fix what it finds, then submit for review.
      </p>
      <div className="mt-6 grid gap-8 lg:grid-cols-[1fr_320px]">
        <NewAssetForm
          partners={user.submitterType === "affiliate_manager" ? (user.affiliatePartners ?? []) : null}
          maxChars={Number(process.env.MAX_CONTENT_CHARS ?? 8000)}
          maxImageBytes={MAX_IMAGE_BYTES}
        />
        <aside className="space-y-3 rounded-md border border-slate-200 bg-white p-4">
          <h2 className="text-sm font-semibold">What happens next</h2>
          <ol className="list-decimal space-y-1 pl-4 text-sm text-slate-600">
            <li>Fixed rules check the copy in under a second.</li>
            <li>Sentences compliance has already approved are recognized.</li>
            <li>You fix any findings and re-run, then submit.</li>
            <li>The reviewer can focus first on what&apos;s new.</li>
          </ol>
          <CheckedFor />
        </aside>
      </div>
    </main>
  );
}

export const metadata: Metadata = { title: "New submission · Precedent" };

// The page itself renders instantly with a placeholder; its data-reading part
// streams in behind a Suspense boundary close to the data (Next 16 instant
// navigations: a client navigation shows the fallback at once).
// Reading text from an uploaded image can take several seconds.
export const maxDuration = 30;

export default function SubmitPage() {
  return (
    <Suspense fallback={<PageSkeleton title="New submission" />}>
      <SubmitContent />
    </Suspense>
  );
}
