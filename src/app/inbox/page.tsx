import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/PageSkeleton";
import { button, cx, timeAgo } from "@/components/ui";
import { demoAddress } from "@/lib/emails";
import { listInbox } from "@/lib/notifications";
import { markInboxRead } from "@/app/actions";
import { RecordView } from "@/components/RecordView";
import { requireUser } from "@/lib/session";

const KIND_LABEL = { approved: "Approved", changes_requested: "Changes requested", resubmitted: "Resubmitted" } as const;
const KIND_STYLE = {
  approved: "bg-emerald-50 text-emerald-800 ring-emerald-200",
  changes_requested: "bg-amber-50 text-amber-900 ring-amber-200",
  resubmitted: "bg-sky-50 text-sky-800 ring-sky-200",
} as const;

async function InboxContent() {
  const user = await requireUser();
  const messages = await listInbox(user.id);
  // Marked read once the page is actually shown (RecordView); the list still shows which ones were new.
  const unread = messages.filter((m) => !m.readAt).length;
  return (
    <main className="mx-auto max-w-3xl px-6 py-8">
      {unread > 0 && <RecordView kind="inbox" />}
      <div className="flex items-center justify-between">
        <h1 className="text-lg font-semibold">Inbox{unread > 0 && <span className="ml-2 text-sm font-normal text-slate-500">{unread} new</span>}</h1>
        {unread > 0 && (
          <form action={markInboxRead}>
            <button className="text-xs text-slate-600 underline hover:text-slate-900">Mark all as read</button>
          </form>
        )}
      </div>
      <p className="mt-2 rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
        These are the emails Precedent sends when a review needs your attention. This demo has no mail server, so they&apos;re
        delivered here instead of to a real address; in production the same messages go out by email or Slack.
      </p>
      {messages.length === 0 ? (
        <p className="mt-6 text-sm text-slate-600">
          No messages yet. You&apos;ll get one when {user.role === "submitter" ? "a reviewer approves your asset or requests changes" : "a submitter resubmits an asset you sent back"}.
        </p>
      ) : (
        <ul className="mt-4 space-y-3">
          {messages.map((m) => (
            <li key={m.id}>
              <article className={cx("rounded-md border bg-white", m.readAt ? "border-slate-200" : "border-teal-300 ring-1 ring-teal-200")}>
                <header className="border-b border-slate-100 px-4 py-2 text-xs text-slate-500">
                  <div className="flex items-center gap-2">
                    {!m.readAt && <span className="rounded bg-teal-600 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-white">New</span>}
                    <span className={cx("rounded px-1.5 py-0.5 ring-1 ring-inset", KIND_STYLE[m.kind])}>{KIND_LABEL[m.kind]}</span>
                    <span className="ml-auto">{timeAgo(m.createdAt)}</span>
                  </div>
                  <div className="mt-1.5">
                    From: Precedent &lt;notifications@clearpath.example&gt; · To: {user.name} &lt;{demoAddress(user.name)}&gt;
                  </div>
                  <h2 className="mt-1 text-sm font-medium text-slate-900">{m.subject}</h2>
                </header>
                <div className="whitespace-pre-wrap px-4 py-3 text-sm text-slate-700">{m.body}</div>
                <footer className="px-4 pb-3">
                  <Link href={user.role === "reviewer" ? `/review/${m.assetId}` : `/assets/${m.assetId}`} className={button.secondary}>
                    Open “{m.assetTitle}”
                  </Link>
                </footer>
              </article>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}

export const metadata: Metadata = { title: "Inbox · Precedent" };

export default function InboxPage() {
  return (
    <Suspense fallback={<PageSkeleton title="Inbox" />}>
      <InboxContent />
    </Suspense>
  );
}
