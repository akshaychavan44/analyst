"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { CircleCheck, LoaderCircle, Mail, Send, TriangleAlert, X } from "lucide-react";
import { sourceIssues, type QualityIssue, type QualityReport } from "@/lib/data/quality";
import type { TableInfo } from "@/lib/data/types";
import { api } from "@/lib/reports/client";
import { ownerFor, type TeamOwner } from "@/lib/team/types";

const OTHER = "__other__";
const field = "rounded-lg border border-zinc-200 bg-white px-2 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500/30";

interface Pick {
  on: boolean;
  owner: string; // owner id, OTHER, or ""
  email: string;
}

type SendResult = { email: string; sent: boolean; error?: string; mailto?: string };

/** Picks who fixes each problem (suggested from the team list), then emails them and adds the problems to the tracker. */
export function SendIssuesPanel({ table, report, onClose }: { table: TableInfo; report: QualityReport; onClose: () => void }) {
  const issues = useMemo(() => sourceIssues(report), [report]);
  const [owners, setOwners] = useState<TeamOwner[] | null>(null);
  const [emailReady, setEmailReady] = useState(true);
  const [picks, setPicks] = useState<Pick[]>([]);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [results, setResults] = useState<SendResult[] | null>(null);

  useEffect(() => {
    api<{ owners: TeamOwner[]; emailReady: boolean }>("/api/issues")
      .then((d) => {
        setOwners(d.owners);
        setEmailReady(d.emailReady);
        setPicks(
          issues.map((i) => {
            const o = ownerFor(d.owners, table.name, i.column);
            return { on: i.severity !== "low" || Boolean(o), owner: o?.id ?? (d.owners.length ? "" : OTHER), email: "" };
          }),
        );
      })
      .catch((e) => setError(e instanceof Error ? e.message : String(e)));
  }, [issues, table.name]);

  const set = (n: number, p: Partial<Pick>) => setPicks((all) => all.map((x, i) => (i === n ? { ...x, ...p } : x)));

  /** Groups the chosen problems by person: one email each. */
  const sends = useMemo(() => {
    const by = new Map<string, { name: string; email: string; team: string; issues: QualityIssue[] }>();
    picks.forEach((p, n) => {
      if (!p.on) return;
      const o = owners?.find((x) => x.id === p.owner);
      const email = (o?.email ?? p.email).trim().toLowerCase();
      if (!email) return;
      const entry = by.get(email) ?? { name: o?.name ?? "", email, team: o?.team ?? "", issues: [] };
      entry.issues.push(issues[n]);
      by.set(email, entry);
    });
    return [...by.values()];
  }, [picks, owners, issues]);
  const missingPerson = picks.some((p, n) => p.on && !owners?.some((o) => o.id === p.owner) && !p.email.trim() && issues[n]);

  async function send() {
    setBusy(true);
    setError(null);
    try {
      const out = await api<{ results: SendResult[] }>("/api/issues", {
        method: "POST",
        body: JSON.stringify({
          table: table.name,
          source: table.source,
          note,
          sends: sends.map((s) => ({
            ...s,
            issues: s.issues.map((i) => ({
              kind: i.kind,
              column: i.column,
              title: i.title,
              advice: i.advice,
              count: i.count,
              rows: i.rows.slice(0, 200),
            })),
          })),
        }),
      });
      setResults(out.results);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rounded-xl border border-indigo-200 bg-white p-3 space-y-3">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h4 className="flex items-center gap-1.5 font-semibold text-sm">
            <Send className="size-4 text-indigo-600" /> Send problems to the team
          </h4>
          <p className="text-xs text-zinc-500 mt-0.5">
            Each person gets one email with their problems and an Excel file of the rows to fix. Everything is tracked on the{" "}
            <Link href="/team" className="text-indigo-700 underline">
              Team page
            </Link>
            .
          </p>
        </div>
        <button onClick={onClose} className="text-zinc-400 hover:text-zinc-700" aria-label="Close">
          <X className="size-4" />
        </button>
      </div>

      {!owners && !error && (
        <p className="flex items-center gap-2 text-xs text-zinc-500">
          <LoaderCircle className="size-3.5 animate-spin" /> Loading your team…
        </p>
      )}
      {owners && owners.length === 0 && (
        <p className="text-xs text-amber-800 bg-amber-50 rounded-lg p-2">
          Tip: add who looks after which data on the{" "}
          <Link href="/team" className="underline">
            Team page
          </Link>{" "}
          (for example “phone columns → CRM team”), and the right person is picked for you each time.
        </p>
      )}
      {!emailReady && (
        <p className="text-xs text-amber-800 bg-amber-50 rounded-lg p-2">
          Email is not set up yet, so problems will be tracked and you get a ready-made email to send yourself.
        </p>
      )}

      {owners && !results && (
        <>
          <ul className="space-y-1.5">
            {issues.map((issue, n) => {
              const p = picks[n];
              if (!p) return null;
              return (
                <li key={n} className="flex flex-wrap items-center gap-2 rounded-lg border border-zinc-100 p-2">
                  <label className="flex items-center gap-2 min-w-0 flex-1 basis-56">
                    <input type="checkbox" checked={p.on} onChange={(e) => set(n, { on: e.target.checked })} />
                    <span className="text-xs min-w-0">
                      <span className="font-medium">{issue.title}</span>
                      <span className="text-zinc-500"> · {issue.count} rows</span>
                    </span>
                  </label>
                  <select value={p.owner} onChange={(e) => set(n, { owner: e.target.value })} disabled={!p.on} className={field}>
                    <option value="">Choose person…</option>
                    {owners.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.name}
                        {o.team ? ` (${o.team})` : ""}
                      </option>
                    ))}
                    <option value={OTHER}>Someone else…</option>
                  </select>
                  {p.owner === OTHER && (
                    <input
                      type="email"
                      value={p.email}
                      onChange={(e) => set(n, { email: e.target.value })}
                      placeholder="their@email.com"
                      disabled={!p.on}
                      className={`${field} w-44`}
                    />
                  )}
                </li>
              );
            })}
          </ul>
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={2}
            placeholder="Note for them (optional), e.g. Please fix by Friday."
            className="w-full rounded-lg border border-zinc-200 p-2 text-xs"
          />
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-zinc-500">
              {sends.length
                ? `${sends.reduce((n, s) => n + s.issues.length, 0)} problem(s) to ${sends.length} person${sends.length > 1 ? "s" : ""}`
                : "Pick problems and a person"}
              {missingPerson && <span className="text-amber-700"> · some ticked problems have no person</span>}
            </span>
            <button
              onClick={send}
              disabled={busy || !sends.length}
              className="inline-flex items-center gap-1.5 rounded-lg btn-primary px-3 py-1.5 text-xs font-medium text-white disabled:opacity-50"
            >
              {busy ? <LoaderCircle className="size-3.5 animate-spin" /> : <Mail className="size-3.5" />} {emailReady ? "Send" : "Track"}
            </button>
          </div>
        </>
      )}

      {error && (
        <p className="flex items-start gap-2 text-xs text-red-700 bg-red-50 rounded-lg p-2">
          <TriangleAlert className="size-3.5 mt-0.5 shrink-0" /> {error}
        </p>
      )}
      {results && (
        <ul className="space-y-1.5">
          {results.map((r) => (
            <li key={r.email} className="flex flex-wrap items-center gap-2 text-xs">
              {r.sent ? <CircleCheck className="size-4 text-emerald-600" /> : <TriangleAlert className="size-4 text-amber-600" />}
              <span>
                {r.sent ? `Emailed ${r.email} and added to the tracker.` : `Added to the tracker for ${r.email}, but not emailed${r.error ? ` (${r.error})` : ""}.`}
              </span>
              {r.mailto && (
                <a href={r.mailto} className="rounded-lg border border-zinc-200 px-2 py-1 font-medium text-indigo-700 hover:bg-zinc-50">
                  Open in my email app
                </a>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
