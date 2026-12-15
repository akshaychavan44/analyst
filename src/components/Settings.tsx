"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { CircleCheck, Clock, HardDrive, KeyRound, LoaderCircle, LogOut, Mail, TriangleAlert, User } from "lucide-react";
import { clearDevice, keepOnDevice, setKeepOnDevice } from "@/lib/data/session";
import { IDLE_MINUTES } from "./IdleGuard";
import { createClient } from "@/lib/supabase/client";
import { AppHeader } from "./AppHeader";

function Card({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) {
  return (
    <section className="rounded-2xl border border-zinc-200 bg-white shadow-sm">
      <h2 className="flex items-center gap-2 px-4 sm:px-5 py-3 border-b border-zinc-100 text-sm font-semibold">
        <span className="text-indigo-600">{icon}</span> {title}
      </h2>
      <div className="p-4 sm:p-5 space-y-3 text-sm">{children}</div>
    </section>
  );
}

const input =
  "w-full rounded-lg border border-zinc-200 px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-400";

export function Settings({ email }: { email: string | null }) {
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [pwBusy, setPwBusy] = useState(false);
  const [pwMsg, setPwMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [emailReady, setEmailReady] = useState<boolean | null>(null);
  const [cleared, setCleared] = useState(false);
  const [keep, setKeep] = useState(true);
  // Read after the page loads (the setting lives in this browser only).
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => setKeep(keepOnDevice()), []);
  const signOutForm = useRef<HTMLFormElement>(null);

  useEffect(() => {
    fetch("/api/health")
      .then((r) => r.json())
      .then((h) => setEmailReady(h.email === "set up"))
      .catch(() => setEmailReady(null));
  }, []);

  async function changePassword(e: React.FormEvent) {
    e.preventDefault();
    setPwMsg(null);
    if (password.length < 6) return setPwMsg({ ok: false, text: "Use at least 6 characters." });
    if (password !== confirm) return setPwMsg({ ok: false, text: "The two passwords don't match." });
    setPwBusy(true);
    const { error } = await createClient().auth.updateUser({ password });
    setPwBusy(false);
    if (error) return setPwMsg({ ok: false, text: error.message });
    setPassword("");
    setConfirm("");
    setPwMsg({ ok: true, text: "Password changed." });
  }

  const initial = (email?.trim()[0] ?? "?").toUpperCase();

  return (
    <div className="flex-1 flex flex-col bg-zinc-50 min-h-dvh">
      <AppHeader email={email} active="settings" />
      <main className="w-full max-w-2xl mx-auto px-4 pt-5 pb-24 sm:py-8 space-y-5">
        <h1 className="text-2xl font-semibold tracking-tight">Settings</h1>

        <Card icon={<User className="size-4" />} title="Account">
          <div className="flex items-center gap-3">
            <span className="grid place-items-center size-12 rounded-full bg-gradient-to-br from-indigo-500 to-blue-600 text-white text-lg font-semibold">
              {initial}
            </span>
            <div className="min-w-0">
              <div className="text-xs text-zinc-500">Email</div>
              <div className="font-medium truncate">{email ?? "…"}</div>
            </div>
          </div>
        </Card>

        <Card icon={<KeyRound className="size-4" />} title="Change password">
          <form onSubmit={changePassword} className="space-y-2.5">
            <input type="password" autoComplete="new-password" placeholder="New password (6+ characters)" value={password} onChange={(e) => setPassword(e.target.value)} className={input} />
            <input type="password" autoComplete="new-password" placeholder="Type it again" value={confirm} onChange={(e) => setConfirm(e.target.value)} className={input} />
            <div className="flex items-center gap-3">
              <button disabled={pwBusy || !password} className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 text-white font-medium px-4 py-2 hover:bg-indigo-700 disabled:opacity-50">
                {pwBusy && <LoaderCircle className="size-4 animate-spin" />} Save password
              </button>
              {pwMsg && <span className={pwMsg.ok ? "text-emerald-700" : "text-red-600"}>{pwMsg.text}</span>}
            </div>
          </form>
        </Card>

        <Card icon={<Mail className="size-4" />} title="Report emails">
          <div className="flex items-start gap-2">
            {emailReady === null ? (
              <LoaderCircle className="size-4 mt-0.5 animate-spin text-zinc-400" />
            ) : emailReady ? (
              <CircleCheck className="size-4 mt-0.5 shrink-0 text-emerald-600" />
            ) : (
              <TriangleAlert className="size-4 mt-0.5 shrink-0 text-amber-600" />
            )}
            <p>
              {emailReady === null
                ? "Checking…"
                : emailReady
                  ? "Emails are switched on. Scheduled reports and alerts will be sent."
                  : "Emails are not switched on yet. Add GMAIL_USER and GMAIL_APP_PASSWORD in Vercel to turn them on."}
            </p>
          </div>
          <div className="flex items-start gap-2 text-zinc-600">
            <Clock className="size-4 mt-0.5 shrink-0 text-zinc-400" />
            <p>
              Scheduled reports and alerts go out once a day at about 8 AM (India time). Choose who gets each report, and how
              often, from <b>Dashboard → Edit & schedule</b>.
            </p>
          </div>
        </Card>

        <Card icon={<HardDrive className="size-4" />} title="Data on this device">
          <label className="flex items-start gap-3 cursor-pointer">
            <input
              type="checkbox"
              checked={keep}
              onChange={async (e) => {
                setKeep(e.target.checked);
                await setKeepOnDevice(e.target.checked);
              }}
              className="mt-1 size-4"
            />
            <span>
              <span className="block font-medium">Keep my files on this device</span>
              <span className="block text-zinc-600">
                {keep
                  ? "Files and answers on the Ask page stay after a reload. Turn this off on a shared phone or computer."
                  : "Files and answers live only in the open tab and are gone when you close it or reload."}
              </span>
            </span>
          </label>
          <p className="text-zinc-600">
            For privacy, files on this device are always cleared after {IDLE_MINUTES} minutes without use, and when you sign out.
            Saved reports are not affected.
          </p>
          <button
            onClick={async () => {
              await clearDevice();
              setCleared(true);
            }}
            className="rounded-lg border border-zinc-200 px-4 py-2 font-medium hover:bg-zinc-50"
          >
            {cleared ? "Cleared ✓" : "Clear data on this device"}
          </button>
        </Card>

        <form ref={signOutForm} action="/auth/signout" method="post">
          <button
            type="button"
            onClick={async () => {
              await clearDevice();
              signOutForm.current?.submit();
            }}
            className="w-full inline-flex items-center justify-center gap-2 rounded-2xl border border-red-200 bg-white text-red-600 font-medium py-3 hover:bg-red-50"
          >
            <LogOut className="size-4" /> Sign out
          </button>
        </form>
      </main>
    </div>
  );
}
