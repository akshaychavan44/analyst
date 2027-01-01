"use client";

import { useState } from "react";
import { ChevronDown, ChevronRight, CircleCheck, Download, Send, ShieldCheck, TriangleAlert } from "lucide-react";
import { downloadCleanExcel } from "@/lib/data/clean-export";
import { KIND_LABEL, isNote, sourceIssues, toConfirm, type QualityIssue, type QualityReport } from "@/lib/data/quality";
import { downloadQualityExcel } from "@/lib/data/quality-export";
import type { TableInfo } from "@/lib/data/types";
import { confirmCount } from "@/lib/data/confirm";
import { ProblemCards } from "./ProblemCards";
import { SendIssuesPanel } from "./SendIssuesPanel";

const BADGE = {
  high: "bg-red-50 text-red-700 border-red-200",
  medium: "bg-amber-50 text-amber-800 border-amber-200",
  low: "bg-sky-50 text-sky-800 border-sky-200",
} as const;
const PRIORITY = { high: "Fix first", medium: "Check", low: "Have a look" } as const;

/** The data check for one table: what was fixed automatically, what needs an answer, and notes, with Excel downloads. */
export function QualityPanel({ table, report, onChange }: { table: TableInfo; report: QualityReport; onChange: (t: TableInfo) => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [sending, setSending] = useState(false);
  const fixed = report.fixed ?? [];
  const confirm = toConfirm(report);
  const notes = report.issues.filter(isNote);
  const fixes = fixed.reduce((n, f) => n + f.count, 0);

  async function download(make: () => Promise<void>) {
    setBusy(true);
    try {
      await make();
    } finally {
      setBusy(false);
    }
  }
  const btn =
    "inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-50";
  const bar = report.score >= 95 ? "bg-emerald-500" : report.score >= 80 ? "bg-amber-500" : "bg-red-500";

  return (
    <div className="rounded-xl border border-zinc-200 bg-zinc-50/60 p-3 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h4 className="flex items-center gap-1.5 font-semibold text-sm">
            <ShieldCheck className="size-4 text-indigo-600" /> Data check
          </h4>
          <p className="text-xs text-zinc-600 mt-0.5">
            {[
              fixes > 0 && `${fixes.toLocaleString()} thing${fixes > 1 ? "s" : ""} fixed for you`,
              confirm.length > 0 ? `${confirmCount(table)} to confirm` : "nothing left to fix",
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <button
            onClick={() => download(() => downloadCleanExcel([table]))}
            disabled={busy}
            className="inline-flex items-center gap-1.5 rounded-lg btn-primary px-2.5 py-1.5 text-xs font-medium text-white disabled:opacity-50"
          >
            <Download className="size-3.5" /> Clean Excel
          </button>
          {sourceIssues(report).length > 0 && (
            <button onClick={() => setSending((v) => !v)} className={btn}>
              <Send className="size-3.5" /> Send to team
            </button>
          )}
          <button onClick={() => download(() => downloadQualityExcel(table, report))} disabled={busy} className={btn}>
            <Download className="size-3.5" /> Report
          </button>
        </div>
      </div>

      {sending && <SendIssuesPanel table={table} report={report} onClose={() => setSending(false)} />}

      {confirm.length > 0 && (
        <section className="space-y-1.5">
          <h5 className="text-xs font-medium text-amber-800">Please confirm: only you can know the right answer</h5>
          <ProblemCards table={table} onChange={onChange} />
        </section>
      )}
      <div>
        <div className="flex justify-between text-[11px] text-zinc-500 mb-1">
          <span>Rows with nothing to confirm</span>
          <span className="font-medium text-zinc-700">{report.score}%</span>
        </div>
        <div className="h-1.5 rounded-full bg-zinc-200 overflow-hidden">
          <div className={`h-full ${bar}`} style={{ width: `${report.score}%` }} />
        </div>
      </div>

      {fixed.length > 0 && (
        <Fold key={confirm.length ? "closed" : "open"} title={`Fixed for you (${fixes.toLocaleString()})`} startOpen={confirm.length === 0}>
          <IssueList issues={fixed} fileRows={report.fileRowNumbers} fixed />
        </Fold>
      )}
      {!fixed.length && !confirm.length && (
        <p className="flex items-center gap-1.5 text-sm text-emerald-700">
          <CircleCheck className="size-4" /> No duplicates, wrong formats or spelling mix-ups.
        </p>
      )}
      {notes.length > 0 && (
        <Fold title={`Left as they are: blanks and unusual values (${notes.length})`}>
          <IssueList issues={notes} fileRows={report.fileRowNumbers} />
        </Fold>
      )}
      {!report.fileRowNumbers && (
        <p className="text-[11px] text-zinc-500">Row numbers count from the first data row as row 2. Re-upload the file for exact file row numbers.</p>
      )}
    </div>
  );
}

/** A heading that opens and closes the part under it. */
function Fold({ title, startOpen = false, children }: { title: string; startOpen?: boolean; children: React.ReactNode }) {
  const [open, setOpen] = useState(startOpen);
  return (
    <section className="space-y-1.5">
      <button onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex items-center gap-1 text-left text-xs font-medium text-zinc-600 hover:text-black">
        {open ? <ChevronDown className="size-3.5 shrink-0" /> : <ChevronRight className="size-3.5 shrink-0" />} {title}
      </button>
      {open && children}
    </section>
  );
}

function IssueList({ issues, fileRows, fixed = false }: { issues: QualityIssue[]; fileRows: boolean; fixed?: boolean }) {
  return (
    <ul className="space-y-1.5">
      {issues.map((issue, n) => (
        <IssueItem key={`${issue.kind}-${issue.column}-${n}`} issue={issue} fileRows={fileRows} fixed={fixed} />
      ))}
    </ul>
  );
}

function IssueItem({ issue, fileRows, fixed }: { issue: QualityIssue; fileRows: boolean; fixed: boolean }) {
  const [open, setOpen] = useState(false);
  const shown = issue.rows.slice(0, 25);
  return (
    <li className="rounded-lg border border-zinc-200 bg-white">
      <button onClick={() => setOpen((o) => !o)} className="w-full flex items-start gap-2 p-2.5 text-left">
        {open ? <ChevronDown className="size-4 mt-0.5 shrink-0 text-zinc-400" /> : <ChevronRight className="size-4 mt-0.5 shrink-0 text-zinc-400" />}
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-medium leading-snug">{issue.title}</span>
          <span className="block text-xs text-zinc-500 mt-0.5">{issue.advice}</span>
        </span>
        <span className="flex flex-col items-end gap-1 shrink-0">
          <span className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${fixed ? "bg-emerald-50 text-emerald-800 border-emerald-200" : isNote(issue) ? "bg-zinc-50 text-zinc-600 border-zinc-200" : BADGE[issue.severity]}`}>
            {fixed ? "Fixed" : isNote(issue) ? "Note" : PRIORITY[issue.severity]}
          </span>
          <span className="text-[11px] text-zinc-500">
            {issue.count.toLocaleString()} row{issue.count === 1 ? "" : "s"}
          </span>
        </span>
      </button>
      {open && shown.length > 0 && (
        <div className="border-t border-zinc-100 overflow-auto max-h-64">
          <table className="min-w-full text-xs">
            <thead className="bg-zinc-50 sticky top-0">
              <tr>
                <th className="text-left font-semibold px-2.5 py-1.5">{fileRows ? "Row in file" : "Row"}</th>
                <th className="text-left font-semibold px-2.5 py-1.5">{issue.column ? (fixed ? "Before" : "Value") : KIND_LABEL[issue.kind]}</th>
                {fixed && <th className="text-left font-semibold px-2.5 py-1.5">Now</th>}
                <th className="text-left font-semibold px-2.5 py-1.5">Note</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((r, i) => (
                <tr key={i} className="border-t border-zinc-100">
                  <td className="px-2.5 py-1 font-mono">{r.row}</td>
                  <td className="px-2.5 py-1 break-all">{r.value}</td>
                  {fixed && <td className="px-2.5 py-1 break-all">{r.now ?? ""}</td>}
                  <td className="px-2.5 py-1 text-zinc-500">{r.note ?? ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {issue.count > shown.length && (
            <p className="flex items-center gap-1 px-2.5 py-1.5 text-[11px] text-zinc-500 border-t border-zinc-100">
              <TriangleAlert className="size-3" /> Showing {shown.length} of {issue.count.toLocaleString()}. The Excel report lists {issue.rows.length < issue.count ? `the first ${issue.rows.length}` : "all"}, with the full row.
            </p>
          )}
        </div>
      )}
    </li>
  );
}
