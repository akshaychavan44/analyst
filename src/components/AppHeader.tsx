import Link from "next/link";

export function AppHeader({ email, active }: { email: string | null; active: "workspace" | "dashboard" }) {
  const tab = (href: string, label: string, on: boolean) => (
    <Link
      href={href}
      className={`px-3 py-1.5 rounded-md text-sm ${on ? "bg-zinc-900 text-white" : "text-zinc-600 hover:bg-zinc-100"}`}
    >
      {label}
    </Link>
  );
  return (
    <header className="flex flex-wrap items-center justify-between gap-2 px-4 sm:px-6 py-3 border-b border-zinc-200 bg-white">
      <div className="flex items-center gap-3">
        <div className="font-semibold text-lg">📊 Analyst</div>
        <nav className="flex gap-1">
          {tab("/workspace", "Ask", active === "workspace")}
          {tab("/dashboard", "Dashboard", active === "dashboard")}
        </nav>
      </div>
      <div className="flex items-center gap-4 text-sm text-zinc-600">
        {email && <span className="hidden sm:inline">{email}</span>}
        <form action="/auth/signout" method="post">
          <button className="underline hover:text-zinc-900">Sign out</button>
        </form>
      </div>
    </header>
  );
}
