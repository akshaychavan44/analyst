"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { CircleCheck, Clock, HardDrive, KeyRound, LoaderCircle, LogOut, Mail, TriangleAlert } from "lucide-react";
import { clearDevice, clearUnlessKept, keepOnDevice, setKeepOnDevice } from "@/lib/data/session";
import { IDLE_MINUTES } from "./IdleGuard";
import { createClient } from "@/lib/supabase/client";
import { AppHeader } from "./AppHeader";
import { PageHeader, Panel } from "./ui";
import { AccessPanel } from "./AccessPanel";

function Card({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) {
  return (
    <Panel icon={icon} title={title} bodyClassName="space-y-3 text-sm">
      {children}
    </Panel>
  );
}

const input =
  "w-full rounded-xl bg-canvas border border-transparent px-3.5 py-2.5 text-sm placeholder:text-zinc-400 focus:outline-none focus:bg-white focus:border-indigo-400 focus:ring-4 focus:ring-indigo-500/10";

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
    <div className="flex-1 flex flex-col bg-canvas min-h-dvh">
      <AppHeader email={email} active="settings" />
      <main className="w-full max-w-6xl mx-auto px-4 pt-6 pb-28 sm:py-10 space-y-6">
        <PageHeader title="Settings" subtitle="Your account, report emails and what is kept on this device." />

        <div className="grid gap-6 lg:grid-cols-[320px_minmax(0,1fr)] items-start">
        <aside className="rounded-3xl bg-white p-6 text-center lg:sticky lg:top-24">
          <span className="mx-auto grid place-items-center size-20 rounded-full bg-black text-white text-3xl font-medium">{initial}</span>
          <div className="mt-4 text-xs text-zinc-500">Signed in as</div>
          <div className="font-medium truncate">{email ?? "…"}</div>
          <form ref={signOutForm} action="/auth/signout" method="post" className="mt-5">
            <button
              type="button"
              onClick={async () => {
                await clearUnlessKept();
                signOutForm.current?.submit();
              }}
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-red-50 text-red-600 text-sm font-medium py-2.5 hover:bg-red-100"
            >
              <LogOut className="size-4" /> Sign out
            </button>
          </form>
        </aside>

        <div className="space-y-6 min-w-0">
        <AccessPanel />

        <Card icon={<KeyRound className="size-4" />} title="Change password">
          <form onSubmit={changePassword} className="space-y-2.5">
            <input type="password" autoComplete="new-password" placeholder="New password (6+ characters)" value={password} onChange={(e) => setPassword(e.target.value)} className={input} />
            <input type="password" autoComplete="new-password" placeholder="Type it again" value={confirm} onChange={(e) => setConfirm(e.target.value)} className={input} />
            <div className="flex items-center gap-3">
              <button disabled={pwBusy || !password} className="inline-flex items-center gap-1.5 rounded-xl btn-primary text-white font-medium px-4 py-2.5 disabled:opacity-50">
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
                  ? "Files and answers on the Ask page are still here after you sign out and back in. Turn this off on a shared phone or computer."
                  : `Files and answers are gone when you close or reload the tab, sign out, or leave it unused for ${IDLE_MINUTES} minutes.`}
              </span>
            </span>
          </label>
          <p className="text-zinc-600">
            Files are kept in this browser only, separately for each account. They don&apos;t appear on your other devices.
            Saved reports are not affected.
          </p>
          <button
            onClick={async () => {
              await clearDevice();
              setCleared(true);
            }}
            className="rounded-xl bg-canvas px-4 py-2.5 font-medium hover:bg-zinc-100"
          >
            {cleared ? "Cleared ✓" : "Clear data on this device"}
          </button>
        </Card>

        </div>
        </div>
      </main>
    </div>
  );
}
