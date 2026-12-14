"use client";

import { useEffect, useState } from "react";
import { LayoutTemplate, LoaderCircle, X } from "lucide-react";
import { api } from "@/lib/reports/client";
import type { Report } from "@/lib/reports/types";

export interface ReportFormat {
  id: string;
  title: string;
  question: string;
  sql: string;
  notes: string;
  /** Built in, or one of the user's saved reports. */
  saved: boolean;
}

/** Ready-made MIS report formats. Each is a question the AI turns into a report for whatever data is loaded. */
export const BUILT_IN_FORMATS: ReportFormat[] = [
  {
    id: "daily-summary",
    title: "Daily summary",
    question: "Daily summary: for each day, the number of records and the totals of the main amount columns. Latest day first.",
    notes: "Daily MIS summary: count of entries and main totals per day, newest first.",
  },
  {
    id: "monthly-trend",
    title: "Month-on-month trend",
    question: "Month-wise totals of the main amount column, with the change from the previous month in % (month over month).",
    notes: "Monthly MIS trend: total per month and % change from the month before.",
  },
  {
    id: "category-breakdown",
    title: "Breakdown by category",
    question: "Break down the records by the main category or status column: count, total of the main amount and % share of the total.",
    notes: "Category / status breakdown with counts, totals and share of total.",
  },
  {
    id: "branch-wise",
    title: "Branch / region / team wise",
    question: "Totals and counts for each branch, region, team or person (whichever column fits), highest first.",
    notes: "Branch / region / team-wise performance, highest first.",
  },
  {
    id: "top-10",
    title: "Top 10",
    question: "Top 10 customers, products or items (whichever fits the data) by the main amount column, with their share of the total.",
    notes: "Top 10 by value, with % share of the total.",
  },
  {
    id: "pending",
    title: "Pending / overdue list",
    question: "List the records that are pending, open, unpaid or overdue (based on a status or due date column), oldest first.",
    notes: "Follow-up list of pending / overdue items, oldest first.",
  },
].map((f) => ({ ...f, sql: "", saved: false }));

/** Lets the user pick a report format (built-in or one of their saved reports) to run on the current data. */
export function FormatPicker({
  highlight,
  onPick,
  onClose,
}: {
  highlight: string | null;
  onPick: (f: ReportFormat) => void;
  onClose: () => void;
}) {
  const [saved, setSaved] = useState<ReportFormat[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    api<{ reports: Report[] }>("/api/reports")
      .then(({ reports }) => {
        if (!live) return;
        setSaved(
          reports.map((r) => ({ id: r.id, title: r.title, question: r.question || r.title, sql: r.sql, notes: r.notes ?? "", saved: true })),
        );
      })
      .catch((e) => live && setError(e instanceof Error ? e.message : String(e)));
    return () => {
      live = false;
    };
  }, []);

  const item = (f: ReportFormat) => (
    <li key={f.id}>
      <button
        onClick={() => onPick(f)}
        className={`w-full text-left rounded-lg border px-3 py-2 hover:border-indigo-300 hover:bg-indigo-50/40 ${highlight === f.id ? "border-indigo-400 bg-indigo-50/60" : "border-zinc-200 bg-white"}`}
      >
        <span className="block text-sm font-medium">{f.title}</span>
        <span className="block text-xs text-zinc-500 line-clamp-2">{f.notes.trim() || f.question}</span>
      </button>
    </li>
  );

  return (
    <section className="rounded-2xl border border-indigo-200 bg-white shadow-sm p-4 space-y-3">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h2 className="flex items-center gap-1.5 font-semibold text-sm">
            <LayoutTemplate className="size-4 text-indigo-600" /> Report formats
          </h2>
          <p className="text-xs text-zinc-500 mt-0.5">Pick a format and it is built from your current data. Then save it as a report if you like.</p>
        </div>
        <button onClick={onClose} title="Close" className="text-zinc-400 hover:text-zinc-700">
          <X className="size-4" />
        </button>
      </div>

      <div>
        <h3 className="text-xs font-semibold text-zinc-600 mb-1.5">Your saved reports</h3>
        {!saved && !error && (
          <p className="flex items-center gap-1.5 text-xs text-zinc-500">
            <LoaderCircle className="size-3.5 animate-spin" /> Loading…
          </p>
        )}
        {error && <p className="text-xs text-red-600">{error}</p>}
        {saved && saved.length === 0 && <p className="text-xs text-zinc-500">None yet. Save an answer as a report and it shows up here as a format.</p>}
        {saved && saved.length > 0 && <ul className="grid sm:grid-cols-2 gap-1.5">{saved.map(item)}</ul>}
      </div>

      <div>
        <h3 className="text-xs font-semibold text-zinc-600 mb-1.5">Ready-made MIS formats</h3>
        <ul className="grid sm:grid-cols-2 gap-1.5">{BUILT_IN_FORMATS.map(item)}</ul>
      </div>
    </section>
  );
}
