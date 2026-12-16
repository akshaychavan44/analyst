"use client";

import { useCallback, useEffect, useState } from "react";
import { BellRing, CircleCheck, CircleDot, LoaderCircle, Plus, RotateCcw, Trash2, TriangleAlert, UserRound, Users } from "lucide-react";
import { api } from "@/lib/reports/client";
import type { IssueTask, TeamOwner } from "@/lib/team/types";
import { AppHeader } from "./AppHeader";
import { Notice, PageHeader, Panel, Stat } from "./ui";

type Filter = "open" | "fixed" | "all";

function ago(iso: string | null): string {
  if (!iso) return "";
  const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs} hr ago`;
  const days = Math.round(hrs / 24);
  return days < 30 ? `${days} day${days > 1 ? "s" : ""} ago` : new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
}

const input =
  "w-full rounded-xl bg-canvas border border-transparent px-3.5 py-2.5 text-sm placeholder:text-zinc-400 focus:outline-none focus:bg-white focus:border-indigo-400 focus:ring-4 focus:ring-indigo-500/10";

/** Team page: who looks after which data, and the open/fixed tracker of problems sent to them. */
export function Team({ email }: { email: string | null }) {
  const [tasks, setTasks] = useState<IssueTask[] | null>(null);
  const [owners, setOwners] = useState<TeamOwner[]>([]);
  const [emailReady, setEmailReady] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>("open");
  const [flash, setFlash] = useState<string | null>(null);
  const [form, setForm] = useState({ name: "", email: "", team: "", table_match: "", column_match: "" });
  const [adding, setAdding] = useState(false);

  const load = useCallback(async () => {
    try {
      const d = await api<{ tasks: IssueTask[]; owners: TeamOwner[]; emailReady: boolean }>("/api/issues");
      setTasks(d.tasks);
      setOwners(d.owners);
      setEmailReady(d.emailReady);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, []);

  useEffect(() => {
    let live = true;
    api<{ tasks: IssueTask[]; owners: TeamOwner[]; emailReady: boolean }>("/api/issues")
      .then((d) => {
        if (!live) return;
        setTasks(d.tasks);
        setOwners(d.owners);
        setEmailReady(d.emailReady);
      })
      .catch((e) => live && setError(e instanceof Error ? e.message : String(e)));
    return () => {
      live = false;
    };
  }, []);

  async function setStatus(t: IssueTask, status: "open" | "fixed") {
    const out = await api<{ task: IssueTask }>(`/api/issues/${t.id}`, { method: "PATCH", body: JSON.stringify({ status }) });
    setTasks((all) => all?.map((x) => (x.id === t.id ? out.task : x)) ?? null);
  }

  async function remind(t: IssueTask) {
    try {
      const out = await api<{ reminded: number }>(`/api/issues/${t.id}/remind`, { method: "POST" });
      setFlash(`Reminder sent to ${t.owner_email} (${out.reminded} open problem${out.reminded > 1 ? "s" : ""}).`);
      load();
    } catch (e) {
      setFlash(e instanceof Error ? e.message : String(e));
    }
  }

  async function removeTask(t: IssueTask) {
    await api(`/api/issues/${t.id}`, { method: "DELETE" });
    setTasks((all) => all?.filter((x) => x.id !== t.id) ?? null);
  }

  async function addOwner(e: React.FormEvent) {
    e.preventDefault();
    setAdding(true);
    try {
      const out = await api<{ owner: TeamOwner }>("/api/team/owners", { method: "POST", body: JSON.stringify(form) });
      setOwners((o) => [...o, out.owner]);
      setForm({ name: "", email: "", team: "", table_match: "", column_match: "" });
    } catch (err) {
      setFlash(err instanceof Error ? err.message : String(err));
    } finally {
      setAdding(false);
    }
  }

  async function removeOwner(o: TeamOwner) {
    await api(`/api/team/owners/${o.id}`, { method: "DELETE" });
    setOwners((all) => all.filter((x) => x.id !== o.id));
  }

  const open = tasks?.filter((t) => t.status === "open") ?? [];
  const fixed = tasks?.filter((t) => t.status === "fixed") ?? [];
  const shown = filter === "open" ? open : filter === "fixed" ? fixed : (tasks ?? []);

  // Open problems per person, for the summary.
  const perPerson = Object.entries(
    open.reduce<Record<string, number>>((m, t) => ((m[t.owner_name || t.owner_email] = (m[t.owner_name || t.owner_email] ?? 0) + 1), m), {}),
  ).sort((a, b) => b[1] - a[1]);

  return (
    <div className="flex-1 flex flex-col bg-canvas min-h-dvh">
      <AppHeader email={email} active="team" />
      <main className="px-4 pt-6 pb-28 sm:py-10 space-y-6 max-w-6xl w-full mx-auto">
        <PageHeader title="Team" subtitle="Problems found by the data check go to the person who fixes them, and stay here until they are fixed." />

        {error && <Notice tone="error" icon={<TriangleAlert className="size-4" />}>{error}</Notice>}
        {flash && <Notice>{flash}</Notice>}
        {!emailReady && (
          <Notice tone="warn" icon={<TriangleAlert className="size-4" />}>
            Email is not set up yet (GMAIL_USER and GMAIL_APP_PASSWORD in Vercel). Problems are still tracked, but not emailed.
          </Notice>
        )}

        <div className="grid grid-cols-3 gap-3 sm:gap-4">
          <Stat label="Open" value={tasks ? open.length : "–"} tone={open.length ? "warn" : "default"} icon={<CircleDot className="size-4" />} />
          <Stat label="Fixed" value={tasks ? fixed.length : "–"} tone={fixed.length ? "good" : "default"} icon={<CircleCheck className="size-4" />} />
          <Stat label="People" value={owners.length} icon={<Users className="size-4" />} />
        </div>

        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_380px] items-start">
          <Panel
            icon={<CircleDot className="size-4.5" />}
            title="Problem tracker"
            description="Each problem, who it was sent to, and when."
            actions={
              <div className="flex gap-1 rounded-full bg-canvas p-1 text-xs font-medium">
                {(
                  [
                    ["open", `Open (${open.length})`],
                    ["fixed", `Fixed (${fixed.length})`],
                    ["all", "All"],
                  ] as const
                ).map(([f, label]) => (
                  <button
                    key={f}
                    onClick={() => setFilter(f)}
                    className={`rounded-full px-3 py-1.5 transition ${filter === f ? "bg-black text-white" : "text-zinc-600 hover:text-black"}`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            }
          >
            {perPerson.length > 0 && filter !== "fixed" && (
              <div className="flex flex-wrap gap-1.5 mb-3">
                {perPerson.map(([who, n]) => (
                  <span key={who} className="rounded-full bg-amber-50 text-amber-800 text-xs px-2.5 py-1">
                    {who}: {n} open
                  </span>
                ))}
              </div>
            )}
            {!tasks && !error && (
              <p className="flex items-center gap-2 text-sm text-zinc-500">
                <LoaderCircle className="size-4 animate-spin" /> Loading…
              </p>
            )}
            {tasks && shown.length === 0 && (
              <div className="rounded-2xl bg-canvas px-5 py-8 text-center">
                <CircleCheck className="mx-auto size-7 text-emerald-600" />
                <p className="mt-2 text-sm font-medium text-black">{filter === "open" ? "Nothing open" : "Nothing here yet"}</p>
                {filter === "open" && (
                  <p className="mt-1 text-sm text-zinc-500">On the Ask page, open a table&apos;s data check and press “Send to team”.</p>
                )}
              </div>
            )}
            <ul className="divide-y divide-zinc-100">
              {shown.map((t) => (
                <li key={t.id} className="py-3 flex flex-wrap items-start gap-3">
                  <span className={`mt-0.5 ${t.status === "fixed" ? "text-emerald-600" : "text-amber-600"}`}>
                    {t.status === "fixed" ? <CircleCheck className="size-5" /> : <CircleDot className="size-5" />}
                  </span>
                  <div className="min-w-0 flex-1 basis-60">
                    <div className="text-sm font-medium leading-snug">{t.title}</div>
                    <div className="text-xs text-zinc-500 mt-0.5">
                      <span className="font-mono">{t.table_name}</span>
                      {t.column_name && <> · column {t.column_name}</>} · {t.row_count} rows · {t.owner_name || t.owner_email}
                      {t.team && ` (${t.team})`}
                    </div>
                    <div className="text-[11px] text-zinc-400 mt-0.5">
                      {t.sent_at ? `Emailed ${ago(t.sent_at)}` : `Tracked ${ago(t.created_at)}, not emailed`}
                      {t.reminded_at && ` · reminded ${ago(t.reminded_at)}`}
                      {t.status === "fixed" && ` · fixed ${ago(t.fixed_at)}${t.fixed_how === "auto" ? " (gone from the re-uploaded file)" : ""}`}
                    </div>
                  </div>
                  <div className="flex gap-1.5">
                    {t.status === "open" ? (
                      <>
                        {emailReady && (
                          <button onClick={() => remind(t)} title="Send a reminder" className="grid place-items-center size-8 rounded-lg border border-zinc-200 text-zinc-600 hover:bg-zinc-50">
                            <BellRing className="size-4" />
                          </button>
                        )}
                        <button
                          onClick={() => setStatus(t, "fixed")}
                          className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-emerald-700"
                        >
                          <CircleCheck className="size-3.5" /> Mark fixed
                        </button>
                      </>
                    ) : (
                      <button
                        onClick={() => setStatus(t, "open")}
                        className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 px-2.5 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50"
                      >
                        <RotateCcw className="size-3.5" /> Reopen
                      </button>
                    )}
                    <button onClick={() => removeTask(t)} title="Delete" className="grid place-items-center size-8 rounded-lg text-zinc-400 hover:bg-red-50 hover:text-red-600">
                      <Trash2 className="size-4" />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          </Panel>

          <Panel
            icon={<Users className="size-4.5" />}
            title="Who looks after which data"
            description="When a problem is in a matching file or column, this person gets it. Leave both blank for a catch-all person."
            bodyClassName="space-y-4"
          >
            {owners.length > 0 && (
              <ul className="divide-y divide-zinc-100">
                {owners.map((o) => (
                  <li key={o.id} className="py-2 flex items-center gap-3">
                    <span className="grid place-items-center size-8 rounded-full bg-indigo-50 text-indigo-600">
                      <UserRound className="size-4" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-medium">
                        {o.name} {o.team && <span className="text-zinc-500 font-normal">· {o.team}</span>}
                      </div>
                      <div className="text-xs text-zinc-500 truncate">
                        {o.email} ·{" "}
                        {o.table_match || o.column_match
                          ? [o.table_match && `files with “${o.table_match}”`, o.column_match && `columns with “${o.column_match}”`].filter(Boolean).join(" and ")
                          : "anything not matched"}
                      </div>
                    </div>
                    <button onClick={() => removeOwner(o)} title="Remove" className="grid place-items-center size-8 rounded-lg text-zinc-400 hover:bg-red-50 hover:text-red-600">
                      <Trash2 className="size-4" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <form onSubmit={addOwner} className="space-y-2.5">
              <div className="grid grid-cols-2 gap-2.5">
                <input required placeholder="Name, e.g. Priya" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className={input} />
                <input placeholder="Team, e.g. Sales" value={form.team} onChange={(e) => setForm({ ...form, team: e.target.value })} className={input} />
              </div>
              <input required type="email" placeholder="Email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className={input} />
              <p className="pt-1 text-xs font-medium text-zinc-500">Send them problems in…</p>
              <input placeholder="File name contains, e.g. sales" value={form.table_match} onChange={(e) => setForm({ ...form, table_match: e.target.value })} className={input} />
              <input placeholder="Column contains, e.g. phone" value={form.column_match} onChange={(e) => setForm({ ...form, column_match: e.target.value })} className={input} />
              <button
                disabled={adding}
                className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl btn-primary px-3 py-2.5 text-sm font-medium text-white disabled:opacity-50"
              >
                <Plus className="size-4" /> Add person
              </button>
            </form>
          </Panel>
        </div>
      </main>
    </div>
  );
}
