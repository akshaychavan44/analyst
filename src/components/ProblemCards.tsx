"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Check, LoaderCircle, Pencil, Trash2, TriangleAlert } from "lucide-react";
import { changeValue, heading, keepAll, keepRows, problemGroups, removeRow } from "@/lib/data/confirm";
import { toConfirm, type IssueRow, type QualityIssue } from "@/lib/data/quality";
import type { Cell, TableInfo } from "@/lib/data/types";

const show = (v: Cell | undefined) => (v === null || v === undefined || v === "" ? "(blank)" : String(v));
const AT_A_TIME = 5;
const small = "inline-flex items-center gap-1 rounded-lg border border-zinc-200 bg-white px-2 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-50";

/** Each thing to confirm on its own: only the rows it is about, with the problem value highlighted. */
export function ProblemCards({ table, onChange }: { table: TableInfo; onChange: (t: TableInfo) => Promise<void> }) {
  const [limit, setLimit] = useState(AT_A_TIME);
  const top = useRef<HTMLDivElement>(null);
  // Opening it goes straight to the problem, past the buttons above it.
  useEffect(() => {
    top.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, []);
  const all = toConfirm(table.quality).flatMap((issue) => problemGroups(issue).map((rows) => ({ issue, rows })));
  return (
    <div ref={top} className="space-y-2 scroll-mt-32">
      {all.slice(0, limit).map(({ issue, rows }) => (
        <ProblemCard key={`${issue.kind}-${issue.column}-${issue.kind === "duplicate_ids" ? rows[0]?.value : ""}`} table={table} issue={issue} rows={rows} onChange={onChange} />
      ))}
      {(all.length > limit || all.length > 2) && (
        <div className="flex flex-wrap gap-2">
          {all.length > limit && (
            <button onClick={() => setLimit((n) => n + AT_A_TIME)} className={small}>
              Show more ({all.length - limit} left)
            </button>
          )}
          {all.length > 2 && (
            <button onClick={() => onChange(keepAll(table))} className={small}>
              <Check className="size-3" /> All {all.length} are right, keep everything
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function ProblemCard({
  table,
  issue,
  rows,
  onChange,
}: {
  table: TableInfo;
  issue: QualityIssue;
  rows: IssueRow[];
  onChange: (t: TableInfo) => Promise<void>;
}) {
  const [editing, setEditing] = useState<{ row: number; value: string } | null>(null);
  const [removing, setRemoving] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const column = issue.column ?? table.columns[0]?.name;
  const name = heading(table, column);
  const shared = issue.kind === "duplicate_ids";
  const shown = rows.slice(0, 10);
  const total = shared ? rows.length : issue.count;
  const sideBySide = shared && shown.length <= 3;
  // Details that differ come first: they show whether it is one entry or two.
  const others = table.columns.map((c) => c.name).filter((c) => c !== column);
  const differs = (c: string) => new Set(shown.map((r) => show(r.record[c]))).size > 1;
  const fields = sideBySide ? [...others.filter(differs), ...others.filter((c) => !differs(c))] : others;
  const rowLabel = (r: IssueRow) => `Row ${r.row}`;

  async function run(step: () => Promise<TableInfo> | TableInfo) {
    setBusy(true);
    setError(null);
    try {
      await onChange(await step());
      setEditing(null);
      setRemoving(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  const problemValue = (r: IssueRow) =>
    editing?.row === r.row ? (
      <form
        className="flex flex-wrap gap-1"
        onSubmit={(e) => {
          e.preventDefault();
          run(() => changeValue(table, issue, r, editing.value));
        }}
      >
        <input
          autoFocus
          aria-label={`New ${name} for row ${r.row}`}
          value={editing.value}
          onChange={(e) => setEditing({ row: r.row, value: e.target.value })}
          className="w-28 min-w-0 rounded-md border border-amber-400 bg-white px-2 py-1 text-sm focus:outline-none focus:ring-2 focus:ring-amber-400/40"
        />
        <button disabled={busy} className="rounded-md btn-primary px-2 py-1 text-xs font-medium text-white disabled:opacity-50">
          Save
        </button>
        <button type="button" onClick={() => setEditing(null)} className={small}>
          Cancel
        </button>
      </form>
    ) : (
      <mark className="rounded-md bg-amber-200 px-1.5 py-0.5 font-semibold text-amber-950">{r.value}</mark>
    );

  // Records are corrected on their own page: this table is only a copy of them.
  const actions = (r: IssueRow) =>
    table.recordsListId ? null : removing === r.row ? (
      <span className="flex flex-wrap items-center gap-1">
        <button onClick={() => run(() => removeRow(table, issue, r))} disabled={busy} className="rounded-lg bg-red-600 px-2 py-1 text-xs font-medium text-white disabled:opacity-50">
          Yes, remove
        </button>
        <button onClick={() => setRemoving(null)} className={small}>
          Cancel
        </button>
      </span>
    ) : (
      <span className="flex flex-wrap gap-1">
        <button onClick={() => setEditing({ row: r.row, value: r.value })} disabled={busy} className={small}>
          <Pencil className="size-3" /> Change
        </button>
        <button onClick={() => setRemoving(r.row)} disabled={busy} aria-label={`Remove row ${r.row}`} className={small}>
          <Trash2 className="size-3" /> Remove
        </button>
      </span>
    );

  return (
    <section className="rounded-xl border border-amber-300 bg-white">
      <div className="flex items-start gap-2 rounded-t-xl bg-amber-50 p-3">
        <TriangleAlert className="mt-0.5 size-4 shrink-0 text-amber-600" />
        <div className="min-w-0">
          <h5 className="text-sm font-semibold break-words text-amber-950">
            {shared ? `${name} ${rows[0].value} is on ${rows.length} different rows` : issue.title}
          </h5>
          <p className="mt-0.5 text-xs text-amber-900">
            {shared ? `The other details are not the same, so nothing was removed. Is one ${name} a typing mistake?` : issue.advice}
          </p>
        </div>
      </div>

      <div className={`overflow-auto ${sideBySide ? "" : "max-h-[420px]"}`}>
        {sideBySide ? (
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-zinc-500">
                <th className="px-3 py-2 font-medium" />
                {shown.map((r) => (
                  <th key={r.row} className="px-3 py-2 font-medium">
                    {rowLabel(r)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              <tr className="bg-amber-50/60">
                <th className="px-3 py-2 text-left align-top font-semibold">{name}</th>
                {shown.map((r) => (
                  <td key={r.row} className="px-3 py-2 align-top">
                    {problemValue(r)}
                    {editing?.row !== r.row && <div className="mt-2">{actions(r)}</div>}
                  </td>
                ))}
              </tr>
              {fields.map((c) => (
                <tr key={c} className={`border-t border-zinc-100 ${differs(c) ? "" : "text-zinc-400"}`}>
                  <th className="px-3 py-1.5 text-left text-xs font-normal text-zinc-500">{heading(table, c)}</th>
                  {shown.map((r) => (
                    <td key={r.row} className="px-3 py-1.5 break-words">
                      {show(r.record[c])}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <table className="min-w-full text-sm">
            <thead className="text-left text-xs text-zinc-500">
              <tr>
                <th className="px-3 py-2 font-medium">Row</th>
                <th className="px-3 py-2 font-semibold text-zinc-900">{name}</th>
                <th className="px-3 py-2" />
                {fields.map((c) => (
                  <th key={c} className="px-3 py-2 font-medium whitespace-nowrap">
                    {heading(table, c)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.row} className="border-t border-zinc-100 whitespace-nowrap">
                  <td className="px-3 py-1.5 text-xs text-zinc-500">{r.row}</td>
                  <td className="px-3 py-1.5 bg-amber-50/60">{problemValue(r)}</td>
                  <td className="px-3 py-1.5">{actions(r)}</td>
                  {fields.map((c) => (
                    <td key={c} className="px-3 py-1.5">
                      {show(r.record[c])}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {error && (
        <p role="alert" className="mx-3 mb-2 rounded-lg bg-red-50 p-2 text-xs text-red-700">
          {error}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2 border-t border-zinc-100 p-3">
        <button onClick={() => run(() => keepRows(table, issue, rows))} disabled={busy} className={small}>
          {busy ? <LoaderCircle className="size-3 animate-spin" /> : <Check className="size-3" />}
          {rows.length === 2 ? "Both are right, keep them" : total === 1 ? "This is right, keep it" : `All ${total.toLocaleString()} are right, keep them`}
        </button>
        {total > shown.length && (
          <span className="text-xs text-zinc-500">
            Showing {shown.length} of {total.toLocaleString()} rows
          </span>
        )}
        {table.recordsListId && (
          <Link href="/records" className="text-xs font-medium text-indigo-700 hover:underline">
            Correct it on the Records page
          </Link>
        )}
        {table.sheetUrl && <span className="text-xs text-zinc-500">Correct it in your Google Sheet too: saved reports read the sheet itself.</span>}
      </div>
    </section>
  );
}
