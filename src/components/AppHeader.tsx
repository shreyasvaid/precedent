import Link from "next/link";
import { getCurrentUser } from "@/lib/session";

export async function AppHeader() {
  const user = await getCurrentUser();
  const links =
    user?.role === "submitter"
      ? [
          { href: "/assets", label: "My submissions" },
          { href: "/submit", label: "New submission" },
        ]
      : user?.role === "reviewer"
        ? [
            { href: "/queue", label: "Review queue" },
            { href: "/precedents", label: "Precedents" },
          ]
        : [];
  return (
    <header className="border-b border-slate-200 bg-white">
      <div className="mx-auto flex h-12 max-w-6xl items-center gap-6 px-6">
        <Link href="/" className="text-sm font-semibold text-slate-900">
          Precedent <span className="font-normal text-slate-400">· ClearPath compliance</span>
        </Link>
        <nav className="flex gap-4 text-sm text-slate-600">
          {links.map((l) => (
            <Link key={l.href} href={l.href} className="hover:text-slate-900">
              {l.label}
            </Link>
          ))}
        </nav>
        <div className="ml-auto text-xs text-slate-500">
          {user ? (
            <>
              {user.name} · {user.title}{" "}
              <Link href="/" className="ml-2 text-teal-700 hover:underline">
                Switch persona
              </Link>
            </>
          ) : (
            <Link href="/" className="text-teal-700 hover:underline">
              Pick a persona
            </Link>
          )}
        </div>
      </div>
    </header>
  );
}
