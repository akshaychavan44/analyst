"use client";

import { useState } from "react";
import { ChevronDown, Download, FileText, LoaderCircle, Share2 } from "lucide-react";
import { runLimitedQuery } from "@/lib/data/duckdb";
import type { TableInfo } from "@/lib/data/types";
import { buildReport, change, count, money, monthName, percent, plural, reportColumns, reportTables, setupReport, type MonthReport, type ReportSetup } from "@/lib/monthly-report/report";

interface Choice {
  table?: string;
  date?: string;
  amount?: string;
  month?: string;
  leaveOut?: boolean;
  /** Breakdowns switched off. */
  hidden?: string[];
}

const field = "w-full rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/30";
const label = "block text-xs font-medium text-zinc-600 mb-1";

const visible = (r: MonthReport, c: Choice): MonthReport => ({ ...r, parts: r.parts.filter((p) => !c.hidden?.includes(p.breakdown.column)) });

async function pdfFile(r: MonthReport): Promise<File> {
  const { monthPdf } = await import("@/lib/monthly-report/pdf");
  const bytes = await monthPdf(r);
  const name = `${r.setup.noun} report ${monthName(r.month)}.pdf`.replace(/[\\/:*?"<>|]/g, " ").replace(/ +/g, "-");
  return new File([bytes as BlobPart], name, { type: "application/pdf" });
}

function save(file: File) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(file);
  a.download = file.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}

/** "Monthly report": one tap makes the PDF with the choices AskSheet worked out; the person can look and change them. */
export function MonthReportCard({ tables }: { tables: TableInfo[] }) {
  const options = reportTables(tables);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<"pdf" | "look" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [choice, setChoice] = useState<Choice>({});
  const [made, setMade] = useState<{ setup: ReportSetup; report: MonthReport; from: TableInfo[] } | null>(null);
  const [canShare] = useState(() => typeof navigator !== "undefined" && Boolean(navigator.canShare?.({ files: [new File(["x"], "x.pdf", { type: "application/pdf" })] })));
  if (!options.length) return null;

  async function make(next: Choice): Promise<MonthReport> {
    const known = made && made.from === tables && made.setup.table === (next.table ?? made.setup.table) && made.setup.date === (next.date ?? made.setup.date) && made.setup.amount === (next.amount ?? made.setup.amount);
    const setup = known ? made.setup : await setupReport(tables, runLimitedQuery, next);
    if (!setup) throw new Error("There are no dates in this data, so a monthly report can't be made.");
    const month = next.month && setup.months.includes(next.month) ? next.month : undefined;
    const report = await buildReport(setup, tables, runLimitedQuery, { month, leaveOut: next.leaveOut });
    setMade({ setup, report, from: tables });
    return visible(report, next);
  }

  async function run(kind: "pdf" | "look" | "share", next: Choice = choice) {
    setBusy(kind === "look" ? "look" : "pdf");
    setError(null);
    setChoice(next);
    try {
      const report = await make(next);
      setOpen(true);
      if (kind === "look") return;
      const file = await pdfFile(report);
      if (kind === "pdf") save(file);
      else
        await navigator.share({ files: [file], title: file.name }).catch((e: unknown) => {
          // Closing the share sheet is not a problem; anything else still gives the person the file.
          if (!(e instanceof DOMException && e.name === "AbortError")) save(file);
        });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  const report = made && visible(made.report, choice);
  const s = made?.setup;
  const info = s && tables.find((t) => t.name === s.table);
  const columns = info && reportColumns(info);
  const stat = (title: string, value: string, c: number | null) => (
    <div className="rounded-xl bg-white p-3">
      <p className="text-xs text-zinc-500">{title}</p>
      <p className="mt-0.5 text-lg font-medium break-words">{value}</p>
      {c !== null && <p className="text-xs text-zinc-600">{Math.abs(c) < 0.05 ? "no change" : `${c > 0 ? "▲" : "▼"} ${percent(Math.abs(c))}`}</p>}
    </div>
  );

  return (
    <section aria-label="Monthly report" className="rounded-xl bg-canvas p-3 space-y-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-1 basis-56 items-start gap-2.5">
          <FileText className="size-5 mt-0.5 shrink-0 text-indigo-600" />
          <p className="min-w-0">
            <b className="font-medium">Monthly report</b>
            <span className="block text-xs text-zinc-500">One PDF: main numbers, charts, last month, target and a short summary.</span>
          </p>
        </div>
        <div className="flex gap-1.5">
          <button
            onClick={() => (open ? setOpen(false) : run("look"))}
            disabled={!!busy}
            aria-expanded={open}
            className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-60"
          >
            {busy === "look" ? <LoaderCircle className="size-3.5 animate-spin" /> : <ChevronDown className={`size-3.5 transition ${open ? "rotate-180" : ""}`} />}
            {open ? "Close" : "Look first"}
          </button>
          <button
            onClick={() => run("pdf")}
            disabled={!!busy}
            className="inline-flex items-center gap-1.5 rounded-lg btn-primary px-3 py-1.5 text-xs font-medium text-white disabled:opacity-60"
          >
            {busy === "pdf" ? <LoaderCircle className="size-3.5 animate-spin" /> : <Download className="size-3.5" />} Get PDF
          </button>
        </div>
      </div>
      {error && <p className="rounded-lg bg-red-50 p-2.5 text-red-700">{error}</p>}

      {open && report && s && columns && (
        <div className="space-y-3">
          <div className="grid gap-2 sm:grid-cols-2">
            {options.length > 1 && (
              <label>
                <span className={label}>Made from</span>
                <select className={field} value={s.table} disabled={!!busy} onChange={(e) => run("look", { table: e.target.value })}>
                  {options.map((t) => (
                    <option key={t.name} value={t.name}>
                      {t.source}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label>
              <span className={label}>Month</span>
              <select className={field} value={report.month} disabled={!!busy} onChange={(e) => run("look", { ...choice, month: e.target.value })}>
                {s.months.map((m) => (
                  <option key={m} value={m}>
                    {monthName(m)}
                  </option>
                ))}
              </select>
            </label>
            {columns.amounts.length > 1 && (
              <label>
                <span className={label}>Amount column</span>
                <select className={field} value={s.amount} disabled={!!busy} onChange={(e) => run("look", { ...choice, table: s.table, amount: e.target.value })}>
                  {columns.amounts.map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              </label>
            )}
            {columns.dates.length > 1 && (
              <label>
                <span className={label}>Date column</span>
                <select className={field} value={s.date} disabled={!!busy} onChange={(e) => run("look", { ...choice, table: s.table, month: undefined, date: e.target.value })}>
                  {columns.dates.map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              </label>
            )}
          </div>
          {made.report.parts.length > 0 && (
            <div>
              <span className={label}>Show by</span>
              <div className="flex flex-wrap gap-1.5">
                {made.report.parts.map(({ breakdown: b }) => {
                  const on = !choice.hidden?.includes(b.column);
                  return (
                    <button
                      key={b.column}
                      aria-pressed={on}
                      onClick={() => setChoice((c) => ({ ...c, hidden: on ? [...(c.hidden ?? []), b.column] : c.hidden?.filter((x) => x !== b.column) }))}
                      className={`rounded-full border px-3 py-1.5 text-xs font-medium ${on ? "border-black bg-black text-white" : "border-zinc-200 bg-white text-zinc-600"}`}
                    >
                      {b.label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
          {s.cancelled && (
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={Boolean(choice.leaveOut)} disabled={!!busy} onChange={(e) => run("look", { ...choice, leaveOut: e.target.checked })} className="size-4 accent-black" />
              Leave out {plural(s.row, 2)} marked {s.cancelled.values.join(", ").toLowerCase()}
            </label>
          )}

          <div className={`space-y-3 ${busy ? "opacity-50" : ""}`}>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {stat(s.noun, money(Math.round(report.now.amount), s.currency), change(report.now.amount, report.before?.amount))}
              {stat(plural(s.row, 2).replace(/^./, (x) => x.toUpperCase()), count(report.now.rows), change(report.now.rows, report.before?.rows))}
              {stat(`Average per ${s.row}`, money(Math.round(report.now.rows ? report.now.amount / report.now.rows : 0), s.currency), null)}
              {report.target ? stat("Target reached", percent((report.now.amount / report.target) * 100), null) : report.now.quantity !== null && stat("Quantity", count(report.now.quantity), change(report.now.quantity, report.before?.quantity))}
            </div>
            <div className="rounded-xl bg-white p-3 space-y-1.5">
              {report.summary.map((line) => (
                <p key={line}>{line}</p>
              ))}
              {report.notes.map((line) => (
                <p key={line} className="text-xs text-zinc-500">
                  {line}
                </p>
              ))}
            </div>
          </div>
          {canShare && (
            <button
              onClick={() => run("share")}
              disabled={!!busy}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 disabled:opacity-60"
            >
              <Share2 className="size-3.5" /> Send the PDF
            </button>
          )}
        </div>
      )}
    </section>
  );
}
