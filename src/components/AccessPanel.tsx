"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ChartColumn, LoaderCircle, ShieldCheck } from "lucide-react";
import { Panel } from "./ui";

type Account = { user_id: string; email: string | null; status: "pending" | "approved" | "rejected"; created_at: string };

const LABEL = { pending: "Waiting", approved: "Approved", rejected: "Rejected" } as const;
const TONE = {
  pending: "bg-amber-50 text-amber-800",
  approved: "bg-emerald-50 text-emerald-800",
  rejected: "bg-red-50 text-red-700",
} as const;

/** Admin only (hidden for everyone else): who may use AskSheet. New accounts wait here until approved. */
export function AccessPanel() {
  const [accounts, setAccounts] = useState<Account[] | null>(null);
  const [hidden, setHidden] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/access")
      .then(async (r) => {
        if (r.status === 403 || r.status === 401) return setHidden(true);
        const j = await r.json();
        if (!r.ok) throw new Error(j.error);
        setAccounts(j.accounts);
      })
      .catch((e) => setError(String(e.message ?? e)));
  }, []);

  async function act(userId: string, action: "approve" | "reject") {
    setBusy(userId);
    setError(null);
    try {
      const r = await fetch("/api/access", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ userId, action }) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error);
      setAccounts((list) => list?.map((a) => (a.user_id === userId ? { ...a, status: j.status } : a)) ?? null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  if (hidden) return null;
  return (
    <>
    <Panel icon={<ShieldCheck className="size-4" />} title="Who can use AskSheet" bodyClassName="space-y-3 text-sm">
      <p className="text-zinc-600">New accounts can&apos;t use AskSheet until you approve them. You also get an email for each one.</p>
      {error && <p className="text-red-600">{error}</p>}
      {!accounts && !error && <LoaderCircle className="size-4 animate-spin text-zinc-400" />}
      {accounts && accounts.length === 0 && <p className="text-zinc-500">Nobody else has made an account yet.</p>}
      {accounts && accounts.length > 0 && (
        <ul className="divide-y divide-zinc-100">
          {accounts.map((a) => (
            <li key={a.user_id} className="py-2.5 flex flex-wrap items-center gap-x-3 gap-y-2">
              <div className="min-w-0 flex-1">
                <div className="font-medium truncate">{a.email ?? "(no email)"}</div>
                <div className="text-xs text-zinc-500">Joined {new Date(a.created_at).toLocaleDateString()}</div>
              </div>
              <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${TONE[a.status]}`}>{LABEL[a.status]}</span>
              <div className="flex gap-1.5">
                {a.status !== "approved" && (
                  <button disabled={busy === a.user_id} onClick={() => act(a.user_id, "approve")} className="rounded-lg btn-primary text-white text-xs font-medium px-3 py-1.5 disabled:opacity-50">
                    Approve
                  </button>
                )}
                {a.status !== "rejected" && (
                  <button disabled={busy === a.user_id} onClick={() => act(a.user_id, "reject")} className="rounded-lg border border-zinc-200 text-xs font-medium px-3 py-1.5 hover:bg-red-50 hover:text-red-700 disabled:opacity-50">
                    {a.status === "approved" ? "Remove access" : "Reject"}
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </Panel>
    {accounts && (
      <Panel icon={<ChartColumn className="size-4" />} title="Accuracy test" bodyClassName="space-y-3 text-sm">
        <p className="text-zinc-600">Ask the real AI 100 questions with known right answers, and see how many it gets right.</p>
        <Link href="/accuracy" className="inline-flex rounded-xl btn-primary text-white font-medium px-4 py-2.5">
          Open the test
        </Link>
      </Panel>
    )}
    </>
  );
}
