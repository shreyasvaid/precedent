import { requireUser } from "@/lib/session";

// Placeholder until M3 builds the prioritized queue.
export default async function QueuePage() {
  await requireUser("reviewer");
  return (
    <main className="mx-auto max-w-6xl px-6 py-8">
      <h1 className="text-lg font-semibold">Review queue</h1>
      <p className="mt-2 text-sm text-slate-600">The prioritized queue is coming in the next milestone.</p>
    </main>
  );
}
