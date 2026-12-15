"use client";

import { useState } from "react";
import { ChevronDown, ChevronRight, CircleCheck, Download, Send, ShieldCheck, TriangleAlert } from "lucide-react";
import { KIND_LABEL, type QualityIssue, type QualityReport } from "@/lib/data/quality";
import { downloadQualityExcel } from "@/lib/data/quality-export";
import type { TableInfo } from "@/lib/data/types";
import { SendIssuesPanel } from "./SendIssuesPanel";

const BADGE = {
  high: "bg-red-50 text-red-700 border-red-200",
  medium: "bg-amber-50 text-amber-800 border-amber-200",
  low: "bg-sky-50 text-sky-800 border-sky-200",
} as const;
const PRIORITY = { high: "Fix first", medium: "Check", low: "Have a look" } as const;

/** The data check (discrepancy report) for one table: problems, counts, affected rows, Excel download. */
export function QualityPanel({ table, report }: { table: TableInfo; report: QualityReport }) {
  const [busy, setBusy] = useState(false);
  const [sending, setSending] = useState(false);
  const clean = report.issues.length === 0;
  const bar = report.score >= 95 ? "bg-emerald-500" : report.score >= 80 ? "bg-amber-500" : "bg-red-500";

  return (
    <div className="rounded-xl border border-zinc-200 bg-zinc-50/60 p-3 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h4 className="flex items-center gap-1.5 font-semibold text-sm">
            <ShieldCheck className="size-4 text-indigo-600" /> Data check
          </h4>
          <p className="text-xs text-zinc-600 mt-0.5">
            {clean
              ? `All ${report.rowsChecked.toLocaleString()} rows look fine. No problems found.`
              : `${report.issues.length} kind${report.issues.length > 1 ? "s" : ""} of problem · ${report.affectedRows.toLocaleString()} of ${report.rowsChecked.toLocaleString()} rows need a look`}
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5">
        {!clean && (
          <button
            onClick={() => setSending((s) => !s)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-indigo-700"
          >
            <Send className="size-3.5" /> Send to team
          </button>
        )}
        <button
          onClick={async () => {
            setBusy(true);
            try {
              await downloadQualityExcel(table, report);
            } finally {
              setBusy(false);
            }
          }}
          disabled={busy}
          className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-50"
        >
          <Download className="size-3.5" /> {busy ? "Preparing…" : "Download report (Excel)"}
        </button>
        </div>
      </div>

      {sending && <SendIssuesPanel table={table} report={report} onClose={() => setSending(false)} />}

      <div>
        <div className="flex justify-between text-[11px] text-zinc-500 mb-1">
          <span>Clean rows</span>
          <span className="font-medium text-zinc-700">{report.score}%</span>
        </div>
        <div className="h-1.5 rounded-full bg-zinc-200 overflow-hidden">
          <div className={`h-full ${bar}`} style={{ width: `${report.score}%` }} />
        </div>
      </div>

      {clean ? (
        <p className="flex items-center gap-1.5 text-sm text-emerald-700">
          <CircleCheck className="size-4" /> No duplicates, blanks, wrong formats, odd values or spelling mix-ups.
        </p>
      ) : (
        <ul className="space-y-1.5">
          {report.issues.map((issue, i) => (
            <IssueItem key={`${issue.kind}-${issue.column}-${i}`} issue={issue} fileRows={report.fileRowNumbers} />
          ))}
        </ul>
      )}
      {!report.fileRowNumbers && (
        <p className="text-[11px] text-zinc-500">Row numbers count from the first data row as row 2. Re-upload the file for exact file row numbers.</p>
      )}
    </div>
  );
}

function IssueItem({ issue, fileRows }: { issue: QualityIssue; fileRows: boolean }) {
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
          <span className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${BADGE[issue.severity]}`}>{PRIORITY[issue.severity]}</span>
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
                <th className="text-left font-semibold px-2.5 py-1.5">{issue.column ? "Value" : KIND_LABEL[issue.kind]}</th>
                <th className="text-left font-semibold px-2.5 py-1.5">Note</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((r, i) => (
                <tr key={i} className="border-t border-zinc-100">
                  <td className="px-2.5 py-1 font-mono">{r.row}</td>
                  <td className="px-2.5 py-1 break-all">{r.value}</td>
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
