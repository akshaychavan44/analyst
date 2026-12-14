"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { loadFile, dropTable } from "@/lib/data/load";
import type { QueryResult } from "@/lib/data/types";
import { checkAlert, describeAlert } from "@/lib/reports/alerts";
import { api, uploadTable } from "@/lib/reports/client";
import { scheduleText, type Alert, type AlertCondition, type AlertMeasure, type Dataset, type Report } from "@/lib/reports/types";
import { AppHeader } from "./AppHeader";
import { DataTable } from "./DataTable";
import { parseEmails, ReportSettingsForm, type ReportSettings } from "./ReportSettingsForm";
import { ResultChart, resolveChart } from "./ResultChart";

interface DashboardData {
  reports: Report[];
  alerts: Alert[];
  datasets: Dataset[];
  email: string | null;
  emailReady: boolean;
}

function ago(iso: string | null): string {
  if (!iso) return "never";
  const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs} hr ago`;
  return new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
}

/** Should this report re-run when the dashboard opens? Yes if it reads a live sheet or its data changed. */
function needsRefresh(r: Report, datasets: Dataset[]): boolean {
  if (!r.last_run_at) return true;
  return r.tables.some((t) => {
    const d = datasets.find((x) => x.name === t);
    return d && (d.sheet_url || new Date(d.updated_at) > new Date(r.last_run_at!));
  });
}

export function Dashboard({ email }: { email: string | null }) {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [running, setRunning] = useState<Set<string>>(new Set());
  const [notes, setNotes] = useState<Record<string, string[]>>({});
  const autoRan = useRef(false);

  const load = useCallback(async () => {
    try {
      setData(await api<DashboardData>("/api/reports"));
      setLoadError(null);
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : String(e));
    }
  }, []);

  const refresh = useCallback(async (id: string) => {
    setRunning((s) => new Set(s).add(id));
    try {
      const out = await api<{ result: QueryResult; notes: string[]; ranAt: string }>(`/api/reports/${id}/run`, { method: "POST" });
      setNotes((n) => ({ ...n, [id]: out.notes }));
      setData((d) =>
        d && {
          ...d,
          reports: d.reports.map((r) => (r.id === id ? { ...r, last_result: out.result, last_run_at: out.ranAt, last_error: null } : r)),
        },
      );
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      setData((d) => d && { ...d, reports: d.reports.map((r) => (r.id === id ? { ...r, last_error: message } : r)) });
    } finally {
      setRunning((s) => {
        const next = new Set(s);
        next.delete(id);
        return next;
      });
    }
  }, []);

  useEffect(() => {
    let live = true;
    api<DashboardData>("/api/reports")
      .then((d) => live && setData(d))
      .catch((e) => live && setLoadError(e instanceof Error ? e.message : String(e)));
    return () => {
      live = false;
    };
  }, []);

  // Live: when the page opens, re-run reports whose data may have changed (one at a time).
  useEffect(() => {
    if (!data || autoRan.current) return;
    autoRan.current = true;
    (async () => {
      for (const r of data.reports) if (needsRefresh(r, data.datasets)) await refresh(r.id);
    })();
  }, [data, refresh]);

  return (
    <div className="flex-1 flex flex-col bg-zinc-50">
      <AppHeader email={email} active="dashboard" />
      <main className="p-4 sm:p-6 space-y-6 max-w-7xl w-full mx-auto">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h1 className="text-2xl font-semibold">Dashboard</h1>
            <p className="text-sm text-zinc-600">Your saved reports, always on the latest data.</p>
          </div>
          {data && data.reports.length > 0 && (
            <button
              onClick={async () => {
                for (const r of data.reports) await refresh(r.id);
              }}
              disabled={running.size > 0}
              className="rounded-md border border-zinc-300 bg-white text-sm px-3 py-1.5 disabled:opacity-50"
            >
              {running.size ? "Refreshing…" : "↻ Refresh all"}
            </button>
          )}
        </div>

        {loadError && <p className="text-sm text-red-600 bg-red-50 rounded-md p-3">{loadError}</p>}
        {!data && !loadError && <p className="text-sm text-zinc-500">Loading your reports…</p>}

        {data && !data.emailReady && data.reports.some((r) => r.schedule !== "none") && (
          <p className="text-sm bg-amber-50 border border-amber-200 text-amber-900 rounded-md p-3">
            Emails are not switched on yet, so scheduled reports and alerts can&apos;t be sent. Everything else works.
          </p>
        )}

        {data && data.reports.length === 0 && (
          <div className="text-center border border-dashed border-zinc-300 rounded-xl p-10 bg-white space-y-2">
            <p className="font-medium">No saved reports yet</p>
            <p className="text-sm text-zinc-600">
              Go to <b>Ask</b>, ask a question, then press <b>💾 Save as report</b> on the answer.
            </p>
            <Link href="/workspace" className="inline-block mt-2 rounded-lg bg-blue-600 text-white px-4 py-2 text-sm">
              Ask a question
            </Link>
          </div>
        )}

        {data && data.reports.length > 0 && (
          <div className="grid xl:grid-cols-2 gap-5">
            {data.reports.map((r) => (
              <ReportCard
                key={r.id}
                report={r}
                alerts={data.alerts.filter((a) => a.report_id === r.id)}
                running={running.has(r.id)}
                notes={notes[r.id] ?? []}
                defaultEmail={data.email}
                emailReady={data.emailReady}
                onRefresh={() => refresh(r.id)}
                onChanged={load}
              />
            ))}
          </div>
        )}

        {data && data.datasets.length > 0 && (
          <DatasetsPanel
            datasets={data.datasets}
            onUpdated={async (name) => {
              await load();
              for (const r of data.reports) if (r.tables.includes(name)) await refresh(r.id);
            }}
          />
        )}
      </main>
    </div>
  );
}

function ReportCard({
  report,
  alerts,
  running,
  notes,
  defaultEmail,
  emailReady,
  onRefresh,
  onChanged,
}: {
  report: Report;
  alerts: Alert[];
  running: boolean;
  notes: string[];
  defaultEmail: string | null;
  emailReady: boolean;
  onRefresh: () => void;
  onChanged: () => Promise<void>;
}) {
  const [panel, setPanel] = useState<"none" | "settings" | "alerts" | "table">("none");
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [sending, setSending] = useState(false);
  const result = report.last_result;
  const chart = result ? resolveChart(report.chart, result) : report.chart;

  async function sendNow() {
    setSending(true);
    setMessage(null);
    try {
      const { sentTo } = await api<{ sentTo: string[] }>(`/api/reports/${report.id}/send`, { method: "POST" });
      setMessage({ ok: true, text: `Sent to ${sentTo.join(", ")}.` });
    } catch (e) {
      setMessage({ ok: false, text: e instanceof Error ? e.message : String(e) });
    } finally {
      setSending(false);
    }
  }

  async function remove() {
    if (!window.confirm(`Delete the report “${report.title}”? This can't be undone.`)) return;
    await api(`/api/reports/${report.id}`, { method: "DELETE" });
    await onChanged();
  }

  const btn = "rounded-md border border-zinc-300 bg-white text-xs px-2.5 py-1.5 hover:bg-zinc-50 disabled:opacity-50";

  return (
    <section className="rounded-xl border border-zinc-200 bg-white p-4 sm:p-5 shadow-sm space-y-3 min-w-0">
      <div className="flex justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-lg font-semibold">{report.title}</h2>
          <p className="text-xs text-zinc-500">
            {running ? "Updating…" : `Updated ${ago(report.last_run_at)}`} · 📅 {scheduleText(report)}
            {report.last_sent_at && ` · last emailed ${ago(report.last_sent_at)}`}
          </p>
        </div>
        <button onClick={onRefresh} disabled={running} className={btn} title="Re-run on the latest data">
          {running ? "…" : "↻"}
        </button>
      </div>

      {report.explanation && <p className="text-sm text-zinc-600">{report.explanation}</p>}

      {alerts.length > 0 && result && (
        <ul className="space-y-1">
          {alerts.map((a) => {
            const c = checkAlert(a, result);
            return (
              <li
                key={a.id}
                className={`text-xs rounded-md px-2 py-1 ${c.triggered ? "bg-red-50 text-red-800 border border-red-200" : "bg-emerald-50 text-emerald-800"}`}
              >
                {c.triggered ? "⚠️" : "✓"} Alert if {describeAlert(a)} — {c.message}
              </li>
            );
          })}
        </ul>
      )}

      {report.last_error && <p className="text-sm text-red-600 bg-red-50 rounded-md p-2">{report.last_error}</p>}
      {notes.map((n) => (
        <p key={n} className="text-xs text-amber-700">
          {n}
        </p>
      ))}

      {result &&
        (chart.type !== "none" && panel !== "table" ? (
          <ResultChart spec={chart} result={result} />
        ) : (
          <DataTable columns={result.columns} rows={result.rows} limit={100} />
        ))}

      <div className="flex flex-wrap gap-1.5">
        {chart.type !== "none" && (
          <button onClick={() => setPanel(panel === "table" ? "none" : "table")} className={btn}>
            {panel === "table" ? "Show chart" : "Show table"}
          </button>
        )}
        <a href={`/api/reports/${report.id}/download?format=excel`} className={btn}>
          ⬇ Excel
        </a>
        <a href={`/api/reports/${report.id}/download?format=pdf`} className={btn}>
          ⬇ PDF
        </a>
        <button onClick={sendNow} disabled={sending} className={btn}>
          {sending ? "Sending…" : "✉ Email now"}
        </button>
        <button onClick={() => setPanel(panel === "settings" ? "none" : "settings")} className={btn}>
          ⚙ Schedule
        </button>
        <button onClick={() => setPanel(panel === "alerts" ? "none" : "alerts")} className={btn}>
          🔔 Alerts{alerts.length ? ` (${alerts.length})` : ""}
        </button>
        <button onClick={remove} className={`${btn} text-red-600`}>
          Delete
        </button>
      </div>

      {message && <p className={`text-sm ${message.ok ? "text-emerald-700" : "text-red-600"}`}>{message.text}</p>}
      {!emailReady && panel === "settings" && (
        <p className="text-xs text-amber-700">Emails aren&apos;t switched on yet; your schedule is saved and will start once they are.</p>
      )}

      {panel === "settings" && (
        <SettingsPanel
          report={report}
          defaultEmail={defaultEmail}
          onSaved={async () => {
            await onChanged();
            setPanel("none");
          }}
        />
      )}
      {panel === "alerts" && <AlertsPanel report={report} alerts={alerts} onChanged={onChanged} />}
    </section>
  );
}

function SettingsPanel({ report, defaultEmail, onSaved }: { report: Report; defaultEmail: string | null; onSaved: () => Promise<void> }) {
  const [settings, setSettings] = useState<ReportSettings>({
    title: report.title,
    schedule: report.schedule,
    schedule_day: report.schedule_day,
    format: report.format,
    recipients: report.recipients,
  });
  const [emailsText, setEmailsText] = useState(report.recipients.length ? report.recipients.join(", ") : defaultEmail ?? "");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function save() {
    const recipients = parseEmails(emailsText);
    const bad = recipients.find((r) => !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(r));
    if (bad) return setError(`"${bad}" is not a valid email address.`);
    setBusy(true);
    try {
      await api(`/api/reports/${report.id}`, { method: "PATCH", body: JSON.stringify({ ...settings, recipients }) });
      await onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-3 space-y-3">
      <ReportSettingsForm value={settings} onChange={setSettings} emailsText={emailsText} onEmailsText={setEmailsText} />
      {error && <p className="text-sm text-red-600">{error}</p>}
      <button onClick={save} disabled={busy} className="rounded-md bg-blue-600 text-white text-sm px-4 py-1.5 disabled:opacity-60">
        {busy ? "Saving…" : "Save"}
      </button>
    </div>
  );
}

function AlertsPanel({ report, alerts, onChanged }: { report: Report; alerts: Alert[]; onChanged: () => Promise<void> }) {
  const numeric = (report.last_result?.columns ?? [])
    .map((c) => c.name)
    .filter((n) => report.last_result!.rows.some((r) => typeof r[n] === "number"));
  const [column, setColumn] = useState(numeric[0] ?? "");
  const [measure, setMeasure] = useState<AlertMeasure>("latest");
  const [condition, setCondition] = useState<AlertCondition>("drops_pct");
  const [threshold, setThreshold] = useState("20");
  const [error, setError] = useState<string | null>(null);
  const pct = condition === "drops_pct" || condition === "rises_pct";
  const sel = "rounded-md border border-zinc-300 px-2 py-1.5 text-sm bg-white";

  async function add() {
    setError(null);
    const t = Number(threshold);
    if (!column) return setError("This report has no number column to watch.");
    if (!Number.isFinite(t) || (pct && t <= 0)) return setError("Please enter a number above 0.");
    try {
      await api("/api/alerts", {
        method: "POST",
        body: JSON.stringify({ report_id: report.id, column_name: column, measure, condition, threshold: t }),
      });
      await onChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  return (
    <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-3 space-y-3 text-sm">
      {alerts.length > 0 && (
        <ul className="space-y-1">
          {alerts.map((a) => (
            <li key={a.id} className="flex justify-between gap-2 bg-white rounded-md border border-zinc-200 px-2 py-1.5">
              <span>
                🔔 Email me if {describeAlert(a)}
                {a.last_triggered_at && <span className="text-xs text-red-600"> · last fired {ago(a.last_triggered_at)}</span>}
              </span>
              <button
                className="text-zinc-400 hover:text-red-600"
                title="Remove alert"
                onClick={async () => {
                  await api(`/api/alerts/${a.id}`, { method: "DELETE" });
                  await onChanged();
                }}
              >
                ✕
              </button>
            </li>
          ))}
        </ul>
      )}
      {numeric.length === 0 ? (
        <p className="text-zinc-500">This report has no number column, so it can&apos;t have alerts.</p>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <span>Email me if</span>
            <select className={sel} value={measure} onChange={(e) => setMeasure(e.target.value as AlertMeasure)}>
              <option value="latest">the latest</option>
              <option value="total">the total of</option>
            </select>
            <select className={sel} value={column} onChange={(e) => setColumn(e.target.value)}>
              {numeric.map((n) => (
                <option key={n}>{n}</option>
              ))}
            </select>
            <select className={sel} value={condition} onChange={(e) => setCondition(e.target.value as AlertCondition)}>
              <option value="drops_pct">drops by</option>
              <option value="rises_pct">rises by</option>
              <option value="below">goes below</option>
              <option value="above">goes above</option>
            </select>
            <input className={`${sel} w-24`} inputMode="decimal" value={threshold} onChange={(e) => setThreshold(e.target.value)} />
            {pct && <span>% or more</span>}
            <button onClick={add} className="rounded-md bg-blue-600 text-white text-sm px-3 py-1.5">
              Add alert
            </button>
          </div>
          <p className="text-xs text-zinc-500">
            {measure === "latest"
              ? "“The latest” means the last row (for example this month) compared with the row before it (last month)."
              : "“The total” adds up the whole column and compares it with the total at the previous daily check."}{" "}
            Alerts are checked every morning and emailed to this report&apos;s recipients.
          </p>
        </>
      )}
      {error && <p className="text-red-600">{error}</p>}
    </div>
  );
}

function DatasetsPanel({ datasets, onUpdated }: { datasets: Dataset[]; onUpdated: (name: string) => Promise<void> }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  async function replace(d: Dataset, file: File) {
    setBusy(d.name);
    setMessage(null);
    const taken = new Set<string>();
    let loaded: Awaited<ReturnType<typeof loadFile>> = [];
    try {
      loaded = await loadFile(file, taken);
      if (!loaded.length) throw new Error("No data found in that file.");
      // If the workbook has several sheets, prefer one whose columns match.
      const wanted = d.columns.map((c) => c.name);
      const score = (cols: string[]) => wanted.filter((w) => cols.includes(w)).length;
      const best = [...loaded].sort((a, b) => score(b.columns.map((c) => c.name)) - score(a.columns.map((c) => c.name)))[0];
      const missing = wanted.filter((w) => !best.columns.some((c) => c.name === w));
      if (missing.length) {
        throw new Error(
          `The new file is missing column(s): ${missing.join(", ")}. Use a file with the same columns as before.`,
        );
      }
      await uploadTable(best, d.name);
      setMessage({ ok: true, text: `Updated ${d.name} with ${best.rowCount.toLocaleString()} rows. Refreshing reports…` });
      await onUpdated(d.name);
      setMessage({ ok: true, text: `Updated ${d.name} with ${best.rowCount.toLocaleString()} rows.` });
    } catch (e) {
      setMessage({ ok: false, text: e instanceof Error ? e.message : String(e) });
    } finally {
      for (const t of loaded) await dropTable(t.name).catch(() => {});
      setBusy(null);
    }
  }

  return (
    <section className="rounded-xl border border-zinc-200 bg-white p-4 sm:p-5 space-y-3">
      <div>
        <h2 className="text-lg font-semibold">Your saved data</h2>
        <p className="text-sm text-zinc-600">
          Reports use these tables. Google Sheets update by themselves. For Excel/CSV files, upload the new file here when
          you get fresh data, and every report using it updates.
        </p>
      </div>
      <ul className="divide-y divide-zinc-100">
        {datasets.map((d) => (
          <li key={d.id} className="py-2 flex flex-wrap items-center justify-between gap-2 text-sm">
            <div className="min-w-0">
              <div className="font-mono font-medium break-all">{d.name}</div>
              <div className="text-xs text-zinc-500">
                {d.row_count.toLocaleString()} rows · {d.sheet_url ? "Live Google Sheet" : d.source} · updated {ago(d.updated_at)}
              </div>
            </div>
            {d.sheet_url ? (
              <span className="text-xs text-emerald-700">✓ Updates automatically</span>
            ) : (
              <label className={`rounded-md border border-zinc-300 text-xs px-2.5 py-1.5 cursor-pointer hover:bg-zinc-50 ${busy ? "opacity-50 pointer-events-none" : ""}`}>
                {busy === d.name ? "Uploading…" : "⬆ Upload new version"}
                <input
                  type="file"
                  accept=".xlsx,.xlsm,.csv,.tsv,.txt"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = "";
                    if (f) replace(d, f);
                  }}
                />
              </label>
            )}
          </li>
        ))}
      </ul>
      {message && <p className={`text-sm ${message.ok ? "text-emerald-700" : "text-red-600"}`}>{message.text}</p>}
    </section>
  );
}
