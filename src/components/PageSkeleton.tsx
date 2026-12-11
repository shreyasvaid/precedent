// Placeholder shown instantly on navigation while a page's data loads.
// Static on purpose: no dates, randomness or request data.
export function PageSkeleton({ title }: { title: string }) {
  return (
    <main className="mx-auto max-w-6xl px-6 py-8" aria-busy="true">
      <h1 className="text-lg font-semibold text-slate-900">{title}</h1>
      <div className="mt-6 space-y-3">
        <div className="h-4 w-2/3 animate-pulse rounded bg-slate-200" />
        <div className="h-4 w-1/2 animate-pulse rounded bg-slate-200" />
        <div className="h-32 w-full animate-pulse rounded bg-slate-100" />
      </div>
    </main>
  );
}
