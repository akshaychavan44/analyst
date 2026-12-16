"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ChartColumn, Contact, LayoutDashboard, LogOut, MessageSquareText, Settings, Sparkles, Users } from "lucide-react";
import { clearDevice } from "@/lib/data/session";
import { IdleGuard } from "./IdleGuard";
import { startTour } from "./Tour";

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
    <Link href="/workspace" className="flex items-center gap-2.5 font-semibold tracking-[-0.02em] text-black">
      <span className="grid place-items-center size-8 rounded-[9px] bg-gradient-to-br from-indigo-500 to-blue-600 text-white">
        <ChartColumn className="size-4.5" strokeWidth={2.5} />
      </span>
      <span className="text-[22px]">AskSheet</span>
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
        className="grid place-items-center size-10 rounded-full bg-black text-white text-sm font-semibold hover:bg-[#261e82] transition-colors"
      >
        {initial}
      </button>
      {open && (
        <div className="absolute right-0 mt-2 w-64 rounded-2xl bg-white shadow-[0_20px_40px_-12px_rgba(17,17,16,0.18)] ring-1 ring-black/5 py-1.5 z-50">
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
      <header className="sticky top-0 z-40 bg-canvas/90 backdrop-blur supports-[backdrop-filter]:bg-canvas/75">
        <div className="mx-auto max-w-6xl h-16 px-4 flex items-center justify-between gap-4">
          <Logo />
          <nav className="hidden sm:flex items-center gap-1">
            {NAV.filter((n) => n.page !== "settings").map(({ href, label, page, Icon }) => (
              <Link
                key={href}
                data-tour={`nav-${page}`}
                href={href}
                className={`flex items-center gap-1.5 rounded-full px-4 py-2 text-[15px] font-medium transition ${
                  active === page ? "bg-black text-white" : "text-zinc-700 hover:text-black hover:bg-white"
                }`}
              >
                <Icon className="size-4" /> {label}
              </Link>
            ))}
          </nav>
          <div className="flex items-center gap-2">
            <button
              onClick={startTour}
              aria-label="Show the 5-step guide"
              title="Show the 5-step guide"
              data-tour="help"
              className="grid place-items-center size-10 rounded-full bg-white text-black hover:bg-indigo-50 hover:text-indigo-600 transition-colors"
            >
              <Sparkles className="size-4.5" />
            </button>
            <ProfileMenu email={email} />
          </div>
        </div>
      </header>

      {/* Phone: app-style tab bar at the bottom */}
      <nav className="sm:hidden fixed bottom-0 inset-x-0 z-40 rounded-t-3xl bg-black text-white pb-[env(safe-area-inset-bottom)]">
        <div className="grid h-14" style={{ gridTemplateColumns: `repeat(${NAV.length}, minmax(0, 1fr))` }}>
          {NAV.map(({ href, label, page, Icon }) => (
            <Link
              key={href}
                data-tour={`nav-${page}`}
              href={href}
              className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium ${
                active === page ? "text-white" : "text-white/50"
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
