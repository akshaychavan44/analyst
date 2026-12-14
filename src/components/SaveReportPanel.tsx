"use client";

import Link from "next/link";
import { useState } from "react";
import type { ChartSpec, QueryResult, TableInfo } from "@/lib/data/types";
import { api, tablesUsed, uploadTable } from "@/lib/reports/client";
import { parseEmails, ReportSettingsForm, type ReportSettings } from "./ReportSettingsForm";

export interface SavableAnswer {
  question: string;
  title: string;
  explanation: string;
  sql: string;
  chart: ChartSpec;
  result: QueryResult;
  /** Notes carried over from the report format this answer was made from. */
  notes?: string;
}

/** A first draft of the report's documentation, written from what we already know. The user can edit it. */
function draftNotes(answer: SavableAnswer, tables: TableInfo[]): string {
  if (answer.notes?.trim()) return answer.notes.trim();
  const used = tablesUsed(answer.sql, tables);
  const lines = [
    answer.explanation && `What it shows: ${answer.explanation}`,
    `Question asked: ${answer.question}`,
    `Data used: ${used.map((t) => `${t.name} (from ${t.source}, ${t.rowCount.toLocaleString()} rows)`).join("; ")}`,
    `Saved on: ${new Date().toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}`,
  ];
  return lines.filter(Boolean).join("\n");
}

/** "Save as report": keeps the question, its SQL and a copy of the data so it can re-run and be emailed. */
export function SaveReportPanel({
  answer,
  tables,
  email,
  onClose,
}: {
  answer: SavableAnswer;
  tables: TableInfo[];
  email: string | null;
  onClose: () => void;
}) {
  const [settings, setSettings] = useState<ReportSettings>({
    title: answer.title,
    schedule: "none",
    schedule_day: 1,
    format: "excel",
    recipients: [],
    notes: draftNotes(answer, tables),
  });
  const [emailsText, setEmailsText] = useState(email ?? "");
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [savedId, setSavedId] = useState<string | null>(null);

  async function save() {
    setError(null);
    const recipients = settings.schedule === "none" ? [] : parseEmails(emailsText);
    const bad = recipients.find((r) => !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(r));
    if (bad) return setError(`"${bad}" is not a valid email address.`);
    if (!settings.title.trim()) return setError("Please give the report a name.");
    try {
      const used = tablesUsed(answer.sql, tables);
      for (const [i, t] of used.entries()) {
        setStatus(`Saving data ${i + 1} of ${used.length} (${t.name})…`);
        await uploadTable(t);
      }
      setStatus("Saving report…");
      const { id } = await api<{ id: string }>("/api/reports", {
        method: "POST",
        body: JSON.stringify({
          ...settings,
          recipients,
          question: answer.question,
          explanation: answer.explanation,
          sql: answer.sql,
          chart: answer.chart,
          tables: used.map((t) => t.name),
          result: { ...answer.result, rows: answer.result.rows.slice(0, 2000) },
        }),
      });
      setSavedId(id);
      setStatus(null);
    } catch (e) {
      setStatus(null);
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  if (savedId) {
    return (
      <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-sm space-y-1">
        <p className="font-medium text-emerald-800">✓ Saved “{settings.title}”.</p>
        <p className="text-emerald-800">
          It now shows on your dashboard and re-runs on the latest data.{" "}
          {settings.schedule !== "none" && "It will also be emailed on schedule."}
        </p>
        <Link href="/dashboard" className="inline-block mt-1 text-indigo-700 underline">
          Open dashboard →
        </Link>
      </div>
    );
  }

  return (
    <div className="rounded-lg border border-indigo-200 bg-indigo-50/40 p-4 space-y-3">
      <h4 className="font-semibold">Save as report</h4>
      <ReportSettingsForm value={settings} onChange={setSettings} emailsText={emailsText} onEmailsText={setEmailsText} />
      <p className="text-xs text-zinc-500">
        Saving keeps a private copy of the table(s) this answer uses, so the report can re-run without your computer.
        Google Sheets are re-read live each time.
      </p>
      {error && <p className="text-sm text-red-600">{error}</p>}
      <div className="flex gap-2">
        <button onClick={save} disabled={Boolean(status)} className="rounded-lg bg-indigo-600 text-white text-sm px-4 py-1.5 disabled:opacity-60">
          {status ?? "Save report"}
        </button>
        <button onClick={onClose} disabled={Boolean(status)} className="rounded-lg border border-zinc-200 text-sm px-3 py-1.5">
          Cancel
        </button>
      </div>
    </div>
  );
}
