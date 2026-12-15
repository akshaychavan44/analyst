"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ChartColumn, Contact, LayoutDashboard, LogOut, MessageSquareText, Settings, Users } from "lucide-react";
import { clearDevice } from "@/lib/data/session";
import { IdleGuard } from "./IdleGuard";

type Page = "workspace" | "dashboard" | "team" | "records" | "settings";

const NAV: { href: string; label: string; page: Page; Icon: typeof Settings }[] = [
  { href: "/workspace", label: "Ask", page: "workspace", Icon: MessageSquareText },
  { href: "/dashboard", label: "Dashboard", page: "dashboard", Icon: LayoutDashboard },
  { href: "/records", label: "Records", page: "records", Icon: Contact },
  { href: "/team", label: "Team", page: "team", Icon: Users },
  { href: "/settings", label: "Settings", page: "settings", Icon: Settings },
];

export function Logo() {
  return (
    <Link href="/workspace" className="flex items-center gap-2 font-semibold tracking-tight text-zinc-900">
      <span className="grid place-items-center size-8 rounded-lg bg-gradient-to-br from-indigo-500 to-blue-600 text-white shadow-sm">
        <ChartColumn className="size-4.5" strokeWidth={2.5} />
      </span>
      <span className="text-[17px]">Analyst</span>
    </Link>
  );
}

/** Round avatar with the first letter of the email, and a menu with Settings and Sign out. */
function ProfileMenu({ email }: { email: string | null }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const initial = (email?.trim()[0] ?? "?").toUpperCase();

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | TouchEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", close);
    document.addEventListener("touchstart", close);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("touchstart", close);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  return (
    <div className="relative" ref={ref}>
      <button
        onClick={() => setOpen((o) => !o)}
        aria-label="Account menu"
        aria-expanded={open}
        className="grid place-items-center size-9 rounded-full bg-gradient-to-br from-indigo-500 to-blue-600 text-white text-sm font-semibold shadow-sm ring-2 ring-white hover:ring-indigo-100 transition"
      >
        {initial}
      </button>
      {open && (
        <div className="absolute right-0 mt-2 w-64 rounded-xl border border-zinc-200 bg-white shadow-lg py-1.5 z-50">
          <div className="px-3.5 py-2.5 border-b border-zinc-100 flex items-center gap-3">
            <span className="grid place-items-center size-9 shrink-0 rounded-full bg-gradient-to-br from-indigo-500 to-blue-600 text-white text-sm font-semibold">
              {initial}
            </span>
            <div className="min-w-0">
              <div className="text-xs text-zinc-500">Signed in as</div>
              <div className="text-sm font-medium truncate">{email ?? "…"}</div>
            </div>
          </div>
          <Link
            href="/settings"
            onClick={() => setOpen(false)}
            className="flex items-center gap-2.5 px-3.5 py-2.5 text-sm text-zinc-700 hover:bg-zinc-50"
          >
            <Settings className="size-4 text-zinc-500" /> Settings
          </Link>
          <form ref={formRef} action="/auth/signout" method="post">
            <button
              type="button"
              onClick={async () => {
                await clearDevice(); // don't leave this person's data on a shared phone/computer
                formRef.current?.submit();
              }}
              className="w-full flex items-center gap-2.5 px-3.5 py-2.5 text-sm text-red-600 hover:bg-red-50"
            >
              <LogOut className="size-4" /> Sign out
            </button>
          </form>
        </div>
      )}
    </div>
  );
}

export function AppHeader({ email, active }: { email: string | null; active: Page }) {
  return (
    <>
      <IdleGuard />
      <header className="sticky top-0 z-40 border-b border-zinc-200/80 bg-white/85 backdrop-blur supports-[backdrop-filter]:bg-white/70">
        <div className="mx-auto max-w-6xl h-14 px-4 flex items-center justify-between gap-4">
          <Logo />
          <nav className="hidden sm:flex items-center gap-1 rounded-lg bg-zinc-100 p-1">
            {NAV.filter((n) => n.page !== "settings").map(({ href, label, page, Icon }) => (
              <Link
                key={href}
                href={href}
                className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium transition ${
                  active === page ? "bg-white text-zinc-900 shadow-sm" : "text-zinc-600 hover:text-zinc-900"
                }`}
              >
                <Icon className="size-4" /> {label}
              </Link>
            ))}
          </nav>
          <ProfileMenu email={email} />
        </div>
      </header>

      {/* Phone: app-style tab bar at the bottom */}
      <nav className="sm:hidden fixed bottom-0 inset-x-0 z-40 border-t border-zinc-200 bg-white/95 backdrop-blur pb-[env(safe-area-inset-bottom)]">
        <div className="grid h-14" style={{ gridTemplateColumns: `repeat(${NAV.length}, minmax(0, 1fr))` }}>
          {NAV.map(({ href, label, page, Icon }) => (
            <Link
              key={href}
              href={href}
              className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium ${
                active === page ? "text-indigo-600" : "text-zinc-500"
              }`}
            >
              <Icon className="size-5" strokeWidth={active === page ? 2.4 : 2} />
              {label}
            </Link>
          ))}
        </div>
      </nav>
    </>
  );
}
