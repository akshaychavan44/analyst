"use client";

import { useEffect, useRef, useState } from "react";
import {
  ArrowUp,
  Bookmark,
  CircleCheck,
  Cloud,
  CodeXml,
  Combine,
  Contact,
  Database,
  Download,
  Eye,
  FileSpreadsheet,
  LayoutTemplate,
  Link2,
  LoaderCircle,
  Plus,
  ShieldCheck,
  Sparkles,
  Table2,
  TableProperties,
  TriangleAlert,
  Upload,
  X,
} from "lucide-react";
import { DataTable } from "./DataTable";
import { ResultChart } from "./ResultChart";
import { chartNote, needsMoreRows, resolveChart, wantedChart, withoutChartClaims } from "@/lib/charts/resolve";
import { downloadExcel } from "@/lib/data/export";
import { downloadCleanExcel } from "@/lib/data/clean-export";
import { confirmCount } from "@/lib/data/confirm";
import { sourceIssues } from "@/lib/data/quality";
import { checkTable, cleanAgain, dropTable, loadFile, loadGoogleSheet, needsCleaning } from "@/lib/data/load";
import { quoteIdent, runLimitedQuery, runQuery } from "@/lib/data/duckdb";
import { forgetTable, loadAnswers, rememberTable, restoreTables, saveAnswers } from "@/lib/data/session";
import { attachPage, forgetCloud, pullCloud, pullIfStale, pushCloud, setCloud, type CloudStatus } from "@/lib/data/cloud";
import { checkAnswer, explainDbError, missingTables, preflight, type AnswerCheck } from "@/lib/data/answer-check";
import { buildExplainInput } from "@/lib/data/explain";
import type { NumberCheck } from "@/lib/ask-core";
import type { ChartSpec, QueryResult, TableInfo } from "@/lib/data/types";
import { AppHeader } from "./AppHeader";
import { SaveReportPanel } from "./SaveReportPanel";
import { ProblemCards } from "./ProblemCards";
import { QualityPanel } from "./QualityPanel";
import { FormatPicker, type ReportFormat } from "./FormatPicker";
import { CombinePanel } from "./CombinePanel";
import { linkHints, tableFromQuery } from "@/lib/data/combine";
import { api } from "@/lib/reports/client";
import { issueKey } from "@/lib/team/types";
import { loadRecordsTable } from "@/lib/records/client";
import type { RecordList } from "@/lib/records/fields";

interface Answer {
  id: string;
  question: string;
  title: string;
  explanation: string;
  sql: string;
  chart: ChartSpec;
  result: QueryResult | null;
  error: string | null;
  /** Notes from the report format this answer was built from. */
  notes?: string;
  /** How the app re-counts the key numbers (from the AI), and the result: "Checked" or "Please verify". */
  checks?: NumberCheck[];
  check?: AnswerCheck | null;
  /** Why the chart they asked for isn't the one shown. */
  chartNote?: string | null;
  /** Plain-English summary of the result, written by the AI when "Explain this" is pressed. */
  summary?: string;
}

const EXAMPLES = [
  "Show total sales by month",
  "Top 10 customers by revenue",
  "How many records per status?",
  "Find duplicate phone numbers",
];

const newId = () => Math.random().toString(36).slice(2);

function cleaningNotes(t: TableInfo): string[] {
  const c = t.cleaning;
  return [
    c.emptyRowsRemoved && `${c.emptyRowsRemoved} empty rows removed`,
    c.duplicateRowsRemoved && `${c.duplicateRowsRemoved} duplicate row${c.duplicateRowsRemoved > 1 ? "s" : ""} removed`,
    c.emptyColumnsRemoved && `${c.emptyColumnsRemoved} empty columns removed`,
    c.numbersFixed && `${c.numbersFixed} numbers fixed (₹, commas)`,
    c.datesFixed && `${c.datesFixed} dates standardized`,
    c.blanksStandardized && `${c.blanksStandardized} “NA/-” values blanked`,
    c.totalRowsRemoved && `${c.totalRowsRemoved} “Total” row${c.totalRowsRemoved > 1 ? "s" : ""} removed (so sums aren't doubled)`,
    c.spellingsUnified &&
      `${c.spellingsUnified} spelling${c.spellingsUnified > 1 ? "s" : ""} made the same${c.spellingExamples?.length ? ` (e.g. ${c.spellingExamples.join(", ")})` : ""}`,
    c.renamedColumns.length && `${c.renamedColumns.length} column names tidied`,
  ].filter(Boolean) as string[];
}

/** The tables under the file they came from, so the file's own name shows, with its sheets below it. */
function byFile(tables: TableInfo[]) {
  const files = new Map<string, { key: string; name: string; link: boolean; sheets: boolean; tables: { t: TableInfo; title: string }[] }>();
  for (const t of tables) {
    const [file, ...sheet] = t.source.split(" › ");
    const [key, name] = t.sheetUrl
      ? [t.sheetUrl, "Google Sheet"]
      : t.recordsListId
        ? ["records", "From Records"]
        : /^(Answer|Appended|Lookup): /.test(t.source)
          ? ["made", "Made in AskSheet"]
          : [`file:${file}`, file];
    const group = files.get(key) ?? { key, name, link: Boolean(t.sheetUrl), sheets: key.startsWith("file:"), tables: [] };
    group.tables.push({ t, title: group.sheets && sheet.length ? sheet.join(" › ") : t.name });
    files.set(key, group);
  }
  for (const f of files.values()) {
    // One sheet, or the same file added twice: the table names tell them apart.
    const titles = f.tables.map((x) => x.title);
    if (titles.length === 1 || new Set(titles).size < titles.length) f.tables.forEach((x) => (x.title = x.t.name));
  }
  return [...files.values()];
}

const firstRows = (name: string) => runQuery(`SELECT * FROM ${quoteIdent(name)} LIMIT 100`);

/** "Cleaned for you: 5 duplicate rows removed, 57 spellings made the same. 1 thing to confirm." */
function cleanSummary(files: TableInfo[]): string {
  const sum = (pick: (t: TableInfo) => number | undefined) => files.reduce((n, t) => n + (pick(t) ?? 0), 0);
  const fixed = (kinds: string[]) => sum((t) => t.quality?.fixed?.filter((f) => kinds.includes(f.kind)).reduce((n, f) => n + f.count, 0));
  const parts: [number, string, string][] = [
    [sum((t) => t.cleaning.duplicateRowsRemoved), "duplicate row removed", "duplicate rows removed"],
    [sum((t) => t.cleaning.spellingsUnified), "spelling made the same", "spellings made the same"],
    [fixed(["invalid_phone", "invalid_email", "invalid_date", "invalid_number"]), "wrong value fixed or cleared", "wrong values fixed or cleared"],
    [sum((t) => t.cleaning.numbersFixed + t.cleaning.datesFixed) + fixed(["phone_format"]), "number or date tidied", "numbers and dates tidied"],
  ];
  const done = parts.filter(([n]) => n > 0).map(([n, one, many]) => `${n.toLocaleString()} ${n === 1 ? one : many}`);
  const left = sum(confirmCount);
  const ask = left ? ` ${left} thing${left > 1 ? "s" : ""} to confirm: press the orange “to confirm” above.` : "";
  return `${done.length ? `Cleaned for you: ${done.join(", ")}.` : "Your data is clean. Nothing needed fixing."}${ask}`;
}

export function Workspace({ email }: { email: string | null }) {
  const [tables, setTables] = useState<TableInfo[]>([]);
  const [restoring, setRestoring] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [sheetUrl, setSheetUrl] = useState("");
  const [preview, setPreview] = useState<{ table: string; result: QueryResult } | null>(null);
  /** Whether a preview shows the data too, when the table has something to confirm. */
  const [allRows, setAllRows] = useState(false);
  const [checkOpen, setCheckOpen] = useState<string | null>(null);
  const [formatsOpen, setFormatsOpen] = useState(false);
  const [combineOpen, setCombineOpen] = useState(false);
  const [trackerNote, setTrackerNote] = useState<string | null>(null);
  const [recordsOpen, setRecordsOpen] = useState(false);
  const [recordLists, setRecordLists] = useState<RecordList[] | null>(null);
  const [formatHighlight, setFormatHighlight] = useState<string | null>(null);
  const [question, setQuestion] = useState("");
  const [answers, setAnswers] = useState<Answer[]>([]);
  const [asking, setAsking] = useState(false);
  const taken = useRef(new Set<string>());
  const [cloud, setCloudStatus] = useState<CloudStatus>({ kind: "checking" });
  const shown = useRef<TableInfo[]>([]);
  const fileInput = useRef<HTMLInputElement>(null);
  const bottom = useRef<HTMLDivElement>(null);

  // Bring back data and answers kept on this device (after a reload or switching apps on a phone).
  useEffect(() => {
    let live = true;
    let detach = () => {};
    const onVisible = () => {
      if (document.visibilityState === "visible") pullIfStale();
    };
    (async () => {
      const [saved, oldAnswers] = await Promise.all([restoreTables(), loadAnswers<Answer>()]);
      if (!live) return;
      saved.forEach((t) => taken.current.add(t.name));
      show((prev) => [...saved.filter((t) => !prev.some((p) => p.name === t.name)), ...prev]);
      setAnswers((prev) => (prev.length ? prev : oldAnswers));
      setRestoring(false);
      // Then bring in files saved from the person's other devices.
      detach = attachPage({
        tables: () => shown.current,
        taken: taken.current,
        onAdd: (t) => show((prev) => [...prev, t]),
        onRemove: dropLocal,
        onStatus: setCloudStatus,
      });
      void pullCloud();
      document.addEventListener("visibilitychange", onVisible);
      // Opened from the dashboard's "Use as format": show the format list with that report picked out.
      const params = new URLSearchParams(window.location.search);
      // Opened from Records' "Ask AI": load that list as a table.
      const recordsId = params.get("records");
      if (recordsId) {
        window.history.replaceState(null, "", "/workspace");
        addRecords(recordsId);
      }
      const formatId = params.get("format");
      if (formatId) {
        setFormatHighlight(formatId);
        setFormatsOpen(true);
        window.history.replaceState(null, "", "/workspace");
      }
    })();
    return () => {
      live = false;
      detach();
      document.removeEventListener("visibilitychange", onVisible);
    };
    // Runs once when the page opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!restoring) saveAnswers(answers);
  }, [answers, restoring]);

  /** Changes the list of tables. The ref is what cloud saving reads, between renders. */
  function show(change: (prev: TableInfo[]) => TableInfo[]) {
    shown.current = change(shown.current);
    setTables(shown.current);
  }

  async function addTables(load: () => Promise<TableInfo[]>, label: string) {
    setBusy(label);
    setLoadError(null);
    try {
      const added = await load();
      if (added.length === 0) throw new Error("No data found in that file.");
      show((prev) => [...prev, ...added]);
      for (const t of added) {
        await rememberTable(t);
        void pushCloud(t.name);
      }
      syncTracker(added);
      return true;
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : String(e));
      return false;
    } finally {
      setBusy(null);
    }
  }

  /** Keeps a table that was changed after it was added, on this device and in the cloud. */
  async function saveChanged(t: TableInfo) {
    show((prev) => prev.map((p) => (p.name === t.name ? t : p)));
    await rememberTable(t);
    // The cloud keeps one copy per table, so the old copy goes and the new one is saved.
    void forgetCloud(t.name);
    void pushCloud(t.name);
  }

  /** After the person answers a "to confirm" problem: saves it, and refreshes the preview if it is open. */
  async function onConfirmed(t: TableInfo) {
    await saveChanged(t);
    if (preview?.table === t.name) setPreview({ table: t.name, result: await firstRows(t.name) });
  }

  /** Cleans files added before problems were fixed automatically, and saves the clean copies. */
  async function cleanOlder() {
    setBusy("Cleaning your files…");
    setLoadError(null);
    setPreview(null);
    try {
      for (const t of shown.current.filter(needsCleaning)) {
        await saveChanged(await cleanAgain(t));
      }
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  async function downloadClean() {
    setBusy("Making your clean Excel file…");
    setLoadError(null);
    try {
      await downloadCleanExcel(files);
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  /**
   * Problems sent to the team earlier that are gone from a re-uploaded file are marked fixed
   * on the tracker automatically. Best effort and silent apart from a short note.
   */
  async function syncTracker(added: TableInfo[]) {
    let fixed = 0;
    for (const t of added) {
      if (!t.quality) continue;
      try {
        const out = await api<{ fixed: number }>("/api/issues/sync", {
          method: "POST",
          body: JSON.stringify({ table: t.name, source: t.source, keys: sourceIssues(t.quality).map((i) => issueKey(i.kind, i.column)) }),
        });
        fixed += out.fixed;
      } catch {
        /* tracker not reachable: ignore */
      }
    }
    if (fixed) setTrackerNote(`${fixed} problem${fixed > 1 ? "s" : ""} sent to the team earlier ${fixed > 1 ? "are" : "is"} now fixed in this file, so ${fixed > 1 ? "they were" : "it was"} ticked off on the Team page.`);
  }

  async function toggleRecords() {
    setRecordsOpen((o) => !o);
    if (!recordLists) {
      try {
        setRecordLists((await api<{ lists: RecordList[] }>("/api/records")).lists);
      } catch (e) {
        setLoadError(e instanceof Error ? e.message : String(e));
      }
    }
  }

  /** Loads a customer/employee records list as a table (replacing an older copy of it). */
  async function addRecords(listId: string) {
    setRecordsOpen(false);
    await addTables(async () => {
      const t = await loadRecordsTable(listId, taken.current);
      show((prev) => prev.filter((p) => p.name !== t.name));
      return [t];
    }, "Loading records…");
  }

  /** Adds a table made inside the app (combined data, a kept answer) and keeps it on this device. */
  async function addMadeTable(t: TableInfo) {
    show((prev) => [...prev, t]);
    await rememberTable(t);
    void pushCloud(t.name);
  }

  async function onFiles(files: FileList | null) {
    if (!files) return;
    for (const file of Array.from(files)) {
      await addTables(() => loadFile(file, taken.current), `Reading ${file.name}…`);
    }
  }

  /** "Use this as a demo": loads the sample workbook that ships with the app, the same way as a file the person picks. */
  async function addDemo() {
    await addTables(async () => {
      const res = await fetch("/demo/AskSheet_Demo.xlsx").catch(() => null);
      if (!res?.ok) throw new Error("The demo file could not be opened. Check your internet, reload the page and try again.");
      return loadFile(new File([await res.blob()], "AskSheet_Demo.xlsx"), taken.current);
    }, "Opening the demo file…");
  }

  async function togglePreview(name: string) {
    if (preview?.table === name) return setPreview(null);
    setAllRows(false);
    setPreview({ table: name, result: await firstRows(name) });
  }

  async function toggleCheck(t: TableInfo) {
    if (checkOpen === t.name) return setCheckOpen(null);
    if (!t.quality) {
      const checked = await checkTable(t);
      show((prev) => prev.map((p) => (p.name === t.name ? checked : p)));
      await rememberTable(checked);
    }
    setCheckOpen(t.name);
  }

  async function dropLocal(name: string) {
    show((prev) => prev.filter((t) => t.name !== name));
    setPreview((p) => (p?.table === name ? null : p));
    await dropTable(name);
    await forgetTable(name);
    taken.current.delete(name);
  }

  async function removeTable(name: string) {
    await dropLocal(name);
    void forgetCloud(name);
  }

  async function chooseCloud(on: boolean) {
    setCloudStatus({ kind: "checking" });
    try {
      await setCloud(on);
      await pullCloud();
    } catch (e) {
      setCloudStatus({ kind: "error", message: e instanceof Error ? e.message : String(e) });
    }
  }

  // Recent answers came from a file that isn't loaded now: follow-ups can't work until it is back.
  const missing = restoring ? [] : missingTables(answers.filter((a) => a.sql && a.result).slice(-3).map((a) => a.sql), tables);

  async function callAi(q: string, previous?: { sql: string; error: string }, format?: ReportFormat) {
    const payload = {
      question: q,
      previous,
      template: format ? { title: format.title, sql: format.sql, notes: format.notes } : undefined,
      links: linkHints(tables),
      missing: format ? undefined : missing.slice(0, 30),
      // So a follow-up ("give me a pie chart") is understood. Not for formats: those carry their own SQL.
      history: format
        ? undefined
        : answers
            .filter((a) => a.sql && a.result && !a.error && a.sql.length <= 10_000 && !missingTables([a.sql], tables).length)
            .slice(-3)
            .map((a) => ({
              question: a.question.slice(0, 2000),
              sql: a.sql,
              rowCount: a.result!.rows.length,
              columns: a.result!.columns.slice(0, 50).map((c) => c.name),
            })),
      tables: await Promise.all(
        tables.map(async (t) => ({
          name: t.name,
          rowCount: t.rowCount,
          columns: t.columns,
          keptFrom: t.source.startsWith("Answer: ") ? t.source.slice(8, 300) : undefined,
          // Small sheets (notes, data dictionaries) are sent whole so the AI understands them.
          sample: (await runQuery(`SELECT * FROM ${quoteIdent(t.name)} LIMIT ${t.rowCount <= 30 && t.columns.length <= 8 ? 30 : 3}`)).rows,
        })),
      ),
    };
    const res = await fetch("/api/ask", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    });
    const body = await res.json();
    if (!res.ok) throw new Error(body.error ?? "The AI request failed.");
    return body as { kind: "query" | "text"; sql: string; explanation: string; title: string; chart: ChartSpec; checks?: NumberCheck[] };
  }

  /** Safety check, then runs the query, then re-counts the key numbers from the raw files. */
  async function execSafely(
    sql: string,
    checks: NumberCheck[] = [],
  ): Promise<{ result: QueryResult | null; error: string | null; check: AnswerCheck | null }> {
    const pre = preflight(sql, tables);
    if (pre.blocked) return { result: null, error: pre.blocked, check: null };
    let result: QueryResult;
    try {
      result = await runLimitedQuery(sql.trim().replace(/;\s*$/, ""));
    } catch (e) {
      return { result: null, error: explainDbError(e instanceof Error ? e.message : String(e)), check: null };
    }
    let check: AnswerCheck | null = null;
    try {
      check = await checkAnswer({ sql, result, checks, tables, run: (q) => runLimitedQuery(q, 15_000) });
    } catch {
      check = { status: "verify", reasons: ["The numbers could not be re-checked this time."] };
    }
    return { result, error: null, check };
  }

  async function ask(q: string, format?: ReportFormat) {
    if (!q.trim() || tables.length === 0 || asking) return;
    setFormatsOpen(false);
    setAsking(true);
    setQuestion("");
    setTimeout(() => bottom.current?.scrollIntoView({ behavior: "smooth" }), 50);
    const add = (a: Omit<Answer, "id">) =>
      setAnswers((prev) => [
        ...prev,
        { id: newId(), ...a, ...(format && { notes: format.notes, title: format.saved ? format.title : a.title }) },
      ]);
    try {
      let ai = await callAi(q, undefined, format);
      if (ai.kind === "text" || !ai.sql.trim()) {
        add({ question: q, ...ai, sql: "", chart: { type: "none", x: null, y: [] }, result: null, error: null });
        return;
      }
      let run = await execSafely(ai.sql, ai.checks);
      if (run.error) {
        // One automatic retry: show the AI its error and let it fix the SQL.
        ai = await callAi(q, { sql: ai.sql, error: run.error }, format);
        run = await execSafely(ai.sql, ai.checks);
      }
      const wanted = format ? null : wantedChart(q);
      if (wanted && run.result?.rows.length === 1) {
        // They asked for a chart but one row can't be drawn: ask once more, for the breakdown.
        try {
          const ai2 = await callAi(q, { sql: ai.sql, error: needsMoreRows(wanted) });
          const run2 = ai2.sql.trim() ? await execSafely(ai2.sql, ai2.checks) : null;
          if (run2?.result && run2.result.rows.length > 1) [ai, run] = [ai2, run2];
        } catch {
          /* keep the first answer; the note below says why there is no chart */
        }
      }
      const chart = run.result ? resolveChart(ai.chart, run.result, wanted) : ai.chart;
      const note = run.result ? chartNote(wanted, chart, run.result, missing) : null;
      add({ question: q, ...ai, explanation: run.error ? "" : note ? withoutChartClaims(ai.explanation) : ai.explanation, chart, chartNote: note, ...run });
    } catch (e) {
      add({
        question: q,
        title: "Could not answer",
        explanation: "",
        sql: "",
        chart: { type: "none", x: null, y: [] },
        result: null,
        error: e instanceof Error ? e.message : String(e),
      });
    } finally {
      setAsking(false);
      setTimeout(() => bottom.current?.scrollIntoView({ behavior: "smooth" }), 100);
    }
  }

  async function rerun(id: string, sql: string) {
    const run = await execSafely(sql, answers.find((a) => a.id === id)?.checks);
    setAnswers((prev) =>
      prev.map((a) => {
        if (a.id !== id) return a;
        const wanted = wantedChart(a.question);
        const chart = run.result ? resolveChart(a.chart, run.result, wanted) : a.chart;
        return { ...a, sql, ...run, summary: undefined, chart, chartNote: run.result ? chartNote(wanted, chart, run.result, missing) : null };
      }),
    );
  }

  /** "Explain this": sends the finished result (first rows + totals) to the AI for a short summary. One request per tap. */
  async function explain(a: Answer) {
    if (!a.result) return;
    // After "Run edited SQL" the AI's title may no longer fit, but the result and question still do.
    const { summary } = await api<{ summary: string }>("/api/explain", {
      method: "POST",
      body: JSON.stringify(buildExplainInput(a.question, a.title, a.result, a.check?.reasons)),
    });
    // Skip it if the SQL was run again meanwhile: the summary would describe the old numbers.
    setAnswers((prev) => prev.map((x) => (x.id === a.id && x.result === a.result ? { ...x, summary } : x)));
  }

  const ready = tables.length > 0;
  // Uploaded files and sheets, not records lists or tables made in the app.
  const files = tables.filter((t) => !t.recordsListId && !/^(Answer|Appended|Lookup): /.test(t.source));
  const older = tables.filter(needsCleaning);
  const names = [...new Set(files.filter((t) => !t.sheetUrl).map((t) => t.source.split(" › ")[0]))];
  const askHint = names.length === 1 && files.length === tables.length && names[0].length <= 28 ? `Ask about ${names[0]}…` : "Ask a question about your data…";

  return (
    <div className="flex-1 flex flex-col bg-canvas min-h-dvh">
      <AppHeader email={email} active="workspace" />
      <input
        ref={fileInput}
        type="file"
        multiple
        accept=".xlsx,.xlsm,.csv,.tsv,.txt,.xls"
        className="hidden"
        onChange={(e) => {
          onFiles(e.target.files);
          e.target.value = "";
        }}
      />

      <main className="flex-1 w-full max-w-3xl mx-auto px-4 pt-5 pb-44 sm:pb-36 space-y-5">
        {/* Data */}
        <section data-tour="data" className="rounded-2xl bg-white">
          <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-3 px-4 py-3 border-b border-zinc-100">
            <div className="flex items-center gap-2 whitespace-nowrap">
              <Database className="size-4 text-indigo-600" />
              <h2 className="font-semibold text-sm">Your data</h2>
              {ready && <span className="text-xs text-zinc-500">· {tables.length} table{tables.length > 1 ? "s" : ""}</span>}
              {ready && cloud.kind === "saved" && (
                <span className="inline-flex items-center gap-1 text-xs text-emerald-700" title="These files show on all your devices">
                  <Cloud className="size-3.5" /> Saved
                </span>
              )}
            </div>
            {ready && (
              <div className={`grid w-full sm:w-auto sm:flex gap-1.5 [&>button]:justify-center [&>button]:whitespace-nowrap [&>button]:py-2 sm:[&>button]:py-1.5 ${tables.length > 1 ? "grid-cols-2 min-[420px]:grid-cols-4" : "grid-cols-3"}`}>
                {tables.length > 1 && (
                  <button
                    onClick={() => setCombineOpen((o) => !o)}
                    className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium hover:bg-zinc-50 ${combineOpen ? "border-indigo-300 text-indigo-700" : "border-zinc-200 text-zinc-700"}`}
                  >
                    <Combine className="size-3.5" /> Combine
                  </button>
                )}
                <button
                  onClick={toggleRecords}
                  className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium hover:bg-zinc-50 ${recordsOpen ? "border-indigo-300 text-indigo-700" : "border-zinc-200 text-zinc-700"}`}
                >
                  <Contact className="size-3.5" /> Records
                </button>
                <button
                  onClick={() => setSheetOpen((o) => !o)}
                  className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 px-2.5 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50"
                >
                  <Link2 className="size-3.5" /> Sheet
                </button>
                <button
                  onClick={() => fileInput.current?.click()}
                  className="inline-flex items-center gap-1 rounded-lg btn-primary px-2.5 py-1.5 text-xs font-medium text-white"
                >
                  <Plus className="size-3.5" /> Add file
                </button>
              </div>
            )}
          </div>

          <div className="p-4 space-y-3" data-cloud={cloud.kind}>
            {!ready && !restoring && (
              <button
                onClick={() => fileInput.current?.click()}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  onFiles(e.dataTransfer.files);
                }}
                className="w-full rounded-xl border-2 border-dashed border-zinc-200 hover:border-indigo-300 hover:bg-indigo-50/40 transition p-6 text-center"
              >
                <span className="mx-auto grid place-items-center size-11 rounded-full bg-indigo-50 text-indigo-600 mb-2">
                  <Upload className="size-5" />
                </span>
                <span className="block font-medium text-sm">Upload Excel or CSV</span>
                <span className="block text-xs text-zinc-500 mt-0.5">Tap to choose, or drop files here</span>
              </button>
            )}
            {!ready && !restoring && (
              <p className="text-center text-xs text-zinc-500">
                No file handy?{" "}
                <button onClick={addDemo} disabled={!!busy} className="py-1 font-medium text-indigo-700 underline disabled:opacity-50">
                  Use this as a demo
                </button>
              </p>
            )}
            {restoring && (
              <p className="flex items-center gap-2 text-sm text-zinc-500">
                <LoaderCircle className="size-4 animate-spin" /> Loading your data…
              </p>
            )}

            {(sheetOpen || (!ready && !restoring)) && (
              <form
                className="flex gap-2"
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!sheetUrl.trim()) return;
                  const ok = await addTables(() => loadGoogleSheet(sheetUrl, taken.current), "Reading Google Sheet…");
                  if (ok) {
                    setSheetUrl("");
                    setSheetOpen(false);
                  }
                }}
              >
                <div className="relative flex-1 min-w-0">
                  <Link2 className="size-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    value={sheetUrl}
                    onChange={(e) => setSheetUrl(e.target.value)}
                    placeholder="Or paste a Google Sheet link"
                    className="w-full rounded-lg border border-zinc-200 pl-9 pr-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-400"
                  />
                </div>
                <button className="rounded-lg btn-primary text-white text-sm font-medium px-4">Add</button>
              </form>
            )}
            {(sheetOpen || (!ready && !restoring)) && (
              <p className="text-xs text-zinc-500 -mt-1">The sheet must be shared as “Anyone with the link”.</p>
            )}
            {!ready && !restoring && !recordsOpen && (
              <button onClick={toggleRecords} className="inline-flex items-center gap-1.5 text-xs font-medium text-indigo-700 hover:underline">
                <Contact className="size-3.5" /> Or use your customer / employee records
              </button>
            )}

            {recordsOpen && (
              <div className="rounded-xl border border-zinc-200 p-3 space-y-2">
                <p className="text-xs text-zinc-500">Add a records list as a table, to ask about it or combine it with your files:</p>
                {!recordLists && (
                  <p className="flex items-center gap-2 text-xs text-zinc-500">
                    <LoaderCircle className="size-4 animate-spin" /> Loading your lists…
                  </p>
                )}
                {recordLists && recordLists.length === 0 && (
                  <p className="text-xs text-zinc-600">
                    No lists yet. Create one on the <a href="/records" className="text-indigo-700 underline">Records page</a>.
                  </p>
                )}
                <div className="flex flex-wrap gap-1.5">
                  {recordLists?.map((l) => (
                    <button
                      key={l.id}
                      onClick={() => addRecords(l.id)}
                      className="rounded-full border border-zinc-200 px-2.5 py-1 text-xs hover:border-indigo-300 hover:text-indigo-700"
                    >
                      {l.name} · {l.count ?? 0}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {cloud.kind === "ask" && !restoring && (
              <div className="rounded-xl bg-indigo-50 p-3 space-y-2 text-sm">
                <p>
                  <b className="font-medium">See your files on all your devices?</b> AskSheet can save the files you add in your private cloud
                  storage. If you say no, they stay on this device only.
                </p>
                <div className="flex gap-2">
                  <button onClick={() => chooseCloud(true)} className="rounded-lg btn-primary px-3 py-1.5 text-xs font-medium text-white">
                    Save in the cloud
                  </button>
                  <button onClick={() => chooseCloud(false)} className="rounded-lg bg-white px-3 py-1.5 text-xs font-medium text-zinc-700">
                    Only this device
                  </button>
                </div>
              </div>
            )}
            {!restoring && (cloud.kind === "saving" || (cloud.kind === "checking" && !busy)) && (
              <p className="flex items-center gap-2 text-xs text-zinc-500">
                <LoaderCircle className="size-3.5 animate-spin" />
                {cloud.kind === "saving" ? "Saving to your cloud…" : "Checking for files from your other devices…"}
              </p>
            )}
            {cloud.kind === "error" && (
              <p className="text-xs text-amber-800 bg-amber-50 rounded-lg p-2.5">
                Cloud saving had a problem: {cloud.message}{" "}
                <button
                  onClick={() => {
                    setCloudStatus({ kind: "checking" });
                    void pullCloud();
                  }}
                  className="font-medium underline"
                >
                  Try again
                </button>
              </p>
            )}
            {missing.length > 0 && !busy && (
              <div className="rounded-xl bg-amber-50 p-3 space-y-2 text-sm text-amber-900">
                <p>
                  <b className="font-medium break-words">{missing.join(", ")}</b> {missing.length > 1 ? "aren't" : "isn't"} loaded right now, but your last answers
                  came from {missing.length > 1 ? "them" : "it"}.{" "}
                  {cloud.kind === "checking" ? "Still looking in your cloud files…" : "Add it again to ask more about that data."}
                </p>
                {cloud.kind !== "checking" && (
                  <button onClick={() => fileInput.current?.click()} className="rounded-lg btn-primary px-3 py-1.5 text-xs font-medium text-white">
                    Add file
                  </button>
                )}
              </div>
            )}
            {busy && (
              <p className="flex items-center gap-2 text-sm text-indigo-700">
                <LoaderCircle className="size-4 animate-spin" /> {busy}
              </p>
            )}
            {trackerNote && (
              <p className="flex items-start gap-2 text-sm text-emerald-800 bg-emerald-50 rounded-lg p-2.5">
                <CircleCheck className="size-4 mt-0.5 shrink-0" /> {trackerNote}
              </p>
            )}
            {loadError && (
              <p className="flex items-start gap-2 text-sm text-red-700 bg-red-50 rounded-lg p-2.5">
                <TriangleAlert className="size-4 mt-0.5 shrink-0" /> {loadError}
              </p>
            )}

            {ready && (
              <div className="space-y-4">
                {byFile(tables).map((file) => (
                  <section key={file.key} aria-label={file.name}>
                    <h3 className="flex items-start gap-2 rounded-xl bg-canvas px-3 py-2 text-sm">
                      {file.link ? <Link2 className="mt-0.5 size-4 shrink-0 text-emerald-700" /> : <FileSpreadsheet className="mt-0.5 size-4 shrink-0 text-emerald-700" />}
                      <span className="min-w-0 break-words font-semibold">{file.name}</span>
                      {file.tables.length > 1 && <span className="ml-auto shrink-0 text-xs leading-5 text-zinc-500">{file.tables.length} {file.sheets ? "sheets" : "tables"}</span>}
                    </h3>
                    <ul className="divide-y divide-zinc-100">
                      {file.tables.map(({ t, title }) => {
                        const notes = cleaningNotes(t);
                        return (
                          <li key={t.name} className="py-2">
                            <div className="flex items-center gap-2 sm:gap-3">
                              <span className="grid place-items-center size-8 sm:size-9 shrink-0 rounded-lg bg-emerald-50 text-emerald-600">
                                <Table2 className="size-4" />
                              </span>
                              <div className="min-w-0 flex-1">
                                <div className={`text-sm font-medium truncate ${title === t.name ? "font-mono" : ""}`} title={t.name}>{title}</div>
                                <div className="text-xs text-zinc-500 leading-snug">
                                  {t.rowCount.toLocaleString()} rows · {t.columns.length} columns
                                  {needsCleaning(t) ? (
                                    <span className="text-amber-700">
                                      {" "}· {t.quality!.issues.length} problem{t.quality!.issues.length > 1 ? "s" : ""} found
                                    </span>
                                  ) : (
                                    t.quality && <span className="text-emerald-700"> · clean</span>
                                  )}
                                  {!needsCleaning(t) && confirmCount(t) > 0 && (
                                    <>
                                      {" "}·{" "}
                                      <button onClick={() => checkOpen !== t.name && toggleCheck(t)} className="font-medium text-amber-700 underline underline-offset-2 hover:text-amber-900">
                                        {confirmCount(t)} to confirm
                                      </button>
                                    </>
                                  )}
                                </div>
                              </div>
                              <button
                                onClick={() => toggleCheck(t)}
                                title="Data check"
                                data-tour="check"
                                className={`grid place-items-center size-8 rounded-lg hover:bg-zinc-100 ${checkOpen === t.name ? "text-indigo-600" : needsCleaning(t) || confirmCount(t) ? "text-amber-600" : "text-zinc-500"}`}
                              >
                                <ShieldCheck className="size-4" />
                              </button>
                              <button
                                onClick={() => togglePreview(t.name)}
                                title="Preview"
                                className={`grid place-items-center size-8 rounded-lg hover:bg-zinc-100 ${preview?.table === t.name ? "text-indigo-600" : "text-zinc-500"}`}
                              >
                                <Eye className="size-4" />
                              </button>
                              <button
                                onClick={() => removeTable(t.name)}
                                title={cloud.kind !== "off" && cloud.kind !== "ask" && !t.recordsListId ? "Remove from all your devices" : "Remove"}
                                className="grid place-items-center size-8 rounded-lg text-zinc-400 hover:bg-red-50 hover:text-red-600"
                              >
                                <X className="size-4" />
                              </button>
                            </div>
                            {checkOpen === t.name && t.quality && (
                              <div className="mt-2">
                                <QualityPanel table={t} report={t.quality} onChange={onConfirmed} />
                              </div>
                            )}
                            {preview?.table === t.name && (
                              <div className="mt-2 space-y-2">
                                {!needsCleaning(t) && confirmCount(t) > 0 && checkOpen !== t.name && <ProblemCards table={t} onChange={onConfirmed} />}
                                {!needsCleaning(t) && confirmCount(t) > 0 && !allRows ? (
                                  <button onClick={() => setAllRows(true)} className="text-xs font-medium text-indigo-700 hover:underline">
                                    Show all rows of this table
                                  </button>
                                ) : (
                                  <>
                                    {notes.length > 0 && (
                                      <ul className="flex flex-wrap gap-1.5">
                                        {notes.map((n) => (
                                          <li key={n} className="inline-flex items-center gap-1 rounded-full bg-emerald-50 text-emerald-800 text-[11px] px-2 py-0.5">
                                            <CircleCheck className="size-3" /> {n}
                                          </li>
                                        ))}
                                      </ul>
                                    )}
                                    <DataTable columns={preview.result.columns} rows={preview.result.rows} limit={100} />
                                  </>
                                )}
                              </div>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  </section>
                ))}
              </div>
            )}
            {older.length > 0 && !busy && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
                <p className="min-w-0 flex-1 basis-56">
                  {older.length} table{older.length > 1 ? "s were" : " was"} added before automatic cleaning.
                </p>
                <button onClick={cleanOlder} className="inline-flex items-center gap-1.5 rounded-lg btn-primary px-3 py-1.5 text-xs font-medium text-white">
                  <Sparkles className="size-3.5" /> Clean now
                </button>
              </div>
            )}
            {files.length > 0 && older.length === 0 && !busy && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-900">
                <p className="min-w-0 flex-1 basis-56">{cleanSummary(files)}</p>
                <button onClick={downloadClean} className="inline-flex items-center gap-1.5 rounded-lg btn-primary px-3 py-1.5 text-xs font-medium text-white">
                  <Download className="size-3.5" /> Download clean Excel
                </button>
              </div>
            )}
          </div>
        </section>

        {combineOpen && tables.length > 1 && (
          <CombinePanel
            tables={tables}
            taken={taken}
            onDone={(t) => addMadeTable(t)}
            onClose={() => setCombineOpen(false)}
          />
        )}

        {formatsOpen && (
          <FormatPicker
            highlight={formatHighlight}
            onClose={() => setFormatsOpen(false)}
            onPick={(f) => {
              if (!ready) return setLoadError("Add your data first, then pick a format.");
              ask(f.saved ? `Use the format “${f.title}”: ${f.question}` : f.question, f);
            }}
          />
        )}

        {/* Answers, oldest first like a chat */}
        {answers.length === 0 && ready && !asking && (
          <div className="text-center py-6">
            <span className="mx-auto grid place-items-center size-11 rounded-full bg-indigo-50 text-indigo-600 mb-2">
              <Sparkles className="size-5" />
            </span>
            <p className="text-3xl sm:text-4xl font-medium tracking-[-0.02em] text-black">Ask anything about your data</p>
            <p className="text-sm text-zinc-500">Type a question below, in plain English. Try one of these:</p>
            <div className="flex flex-wrap justify-center gap-2 mt-3">
              <button
                onClick={() => setFormatsOpen(true)}
                className="inline-flex items-center gap-1 text-xs rounded-full border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-indigo-700 hover:border-indigo-300"
              >
                <LayoutTemplate className="size-3.5" /> Use a report format
              </button>
              {EXAMPLES.map((ex) => (
                <button
                  key={ex}
                  onClick={() => ask(ex)}
                  className="text-xs rounded-full border border-zinc-200 bg-white px-3 py-1.5 text-zinc-700 hover:border-indigo-300 hover:text-indigo-700"
                >
                  {ex}
                </button>
              ))}
            </div>
          </div>
        )}
        {!ready && !restoring && (
          <p className="text-xs text-center text-zinc-500 px-6">
            {cloud.kind === "off" || cloud.kind === "ask" ? "Your files stay on this device" : "Your files are saved in your private cloud storage"}. Only column names and a few sample rows are sent to the AI to write the query. If you press “Explain this”,
            that answer’s results are sent too.
          </p>
        )}

        {answers.map((a) => (
          <AnswerCard
            key={a.id}
            answer={a}
            tables={tables}
            email={email}
            onRerun={(sql) => rerun(a.id, sql)}
            onExplain={() => explain(a)}
            onKeep={async () => {
              const t = await tableFromQuery(a.sql, a.title, taken.current);
              await addMadeTable(t);
              return t.name;
            }}
            onRemove={() => setAnswers((prev) => prev.filter((x) => x.id !== a.id))}
          />
        ))}

        {asking && (
          <div className="rounded-2xl bg-white p-5">
            <div className="flex items-center gap-2 text-sm text-zinc-600">
              <LoaderCircle className="size-4 animate-spin text-indigo-600" /> Working out the answer…
            </div>
            <div className="mt-4 space-y-2 animate-pulse">
              <div className="h-4 w-1/2 rounded bg-zinc-100" />
              <div className="h-32 rounded-lg bg-zinc-100" />
            </div>
          </div>
        )}
        <div ref={bottom} />
      </main>

      {/* Question box, always at the bottom */}
      <div className="fixed inset-x-0 bottom-14 sm:bottom-0 z-30 bg-gradient-to-t from-canvas via-canvas/95 to-transparent pt-6 pb-3 sm:pb-5 px-4">
        <form
          data-tour="ask"
          className="max-w-3xl mx-auto flex items-end gap-2 rounded-2xl bg-white shadow-lg shadow-zinc-200/60 p-2 focus-within:border-indigo-300 focus-within:ring-4 focus-within:ring-indigo-500/10"
          onSubmit={(e) => {
            e.preventDefault();
            ask(question);
          }}
        >
          <button
            type="button"
            onClick={() => setFormatsOpen((o) => !o)}
            disabled={!ready}
            title="Report formats"
            aria-label="Report formats"
            className={`grid place-items-center size-10 shrink-0 rounded-xl hover:bg-zinc-100 disabled:text-zinc-300 ${formatsOpen ? "text-indigo-600" : "text-zinc-500"}`}
          >
            <LayoutTemplate className="size-5" />
          </button>
          <textarea
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                ask(question);
              }
            }}
            rows={1}
            disabled={!ready}
            placeholder={ready ? askHint : restoring ? "Loading your data…" : "Add data above to start"}
            className="min-w-0 flex-1 resize-none bg-transparent px-2 py-2 text-[15px] leading-6 max-h-32 focus:outline-none disabled:text-zinc-400 placeholder:whitespace-nowrap placeholder:overflow-hidden placeholder:text-ellipsis"
          />
          <button
            disabled={!ready || asking || !question.trim()}
            aria-label="Ask"
            className="grid place-items-center size-10 shrink-0 rounded-xl btn-primary text-white disabled:bg-zinc-200 disabled:text-zinc-400 transition"
          >
            {asking ? <LoaderCircle className="size-5 animate-spin" /> : <ArrowUp className="size-5" />}
          </button>
        </form>
      </div>
    </div>
  );
}

function AnswerCard({
  answer,
  tables,
  email,
  onRerun,
  onExplain,
  onKeep,
  onRemove,
}: {
  answer: Answer;
  tables: TableInfo[];
  email: string | null;
  onRerun: (sql: string) => void;
  onExplain: () => Promise<void>;
  onKeep: () => Promise<string>;
  onRemove: () => void;
}) {
  const [sql, setSql] = useState(answer.sql);
  const [showSql, setShowSql] = useState(false);
  const [showTable, setShowTable] = useState(answer.chart.type === "none");
  const [saving, setSaving] = useState(false);
  const [kept, setKept] = useState<string | null>(null);
  const [explaining, setExplaining] = useState(false);
  const [explainFailed, setExplainFailed] = useState<string | null>(null);
  const btn =
    "inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50";

  return (
    <article className="space-y-2">
      <div className="flex justify-end">
        <p className="max-w-[85%] rounded-2xl rounded-br-md bg-[#3d44e3] text-white text-sm px-3.5 py-2">{answer.question}</p>
      </div>
      <section className="rounded-2xl bg-white p-4 sm:p-5 space-y-4">
        <div className="flex justify-between gap-3">
          <div className="min-w-0">
            <h3 className="font-semibold text-[17px] leading-snug">{answer.title}</h3>
            {answer.explanation && <p className="text-sm text-zinc-600 mt-1 whitespace-pre-line">{answer.explanation}</p>}
            {answer.result && answer.check && <TrustLabel check={answer.check} />}
          </div>
          <button onClick={onRemove} title="Remove this answer" className="text-zinc-300 hover:text-zinc-600 h-fit">
            <X className="size-4" />
          </button>
        </div>

        {answer.error && (
          <p className="flex items-start gap-2 text-sm text-red-700 bg-red-50 rounded-lg p-3">
            <TriangleAlert className="size-4 mt-0.5 shrink-0" /> {answer.error}
          </p>
        )}

        {answer.result && (
          <>
            {answer.chartNote && <p className="text-sm text-amber-900 bg-amber-50 rounded-lg p-3">{answer.chartNote}</p>}
            {answer.chart.type !== "none" && !showTable && <ResultChart spec={answer.chart} result={answer.result} />}
            {(showTable || answer.chart.type === "none") && (
              <DataTable columns={answer.result.columns} rows={answer.result.rows} />
            )}
          </>
        )}

        {answer.result && answer.summary && (
          <div className="rounded-xl bg-indigo-50 p-3.5" aria-live="polite">
            <p className="flex items-center gap-1.5 text-xs font-medium text-indigo-700">
              <Sparkles className="size-3.5" /> In simple words
            </p>
            <p className="mt-1 text-sm leading-relaxed text-zinc-800 whitespace-pre-line">{answer.summary}</p>
          </div>
        )}
        {explainFailed && !answer.summary && (
          <p role="alert" className="flex items-start gap-2 text-sm text-red-700 bg-red-50 rounded-lg p-3">
            <TriangleAlert className="size-4 mt-0.5 shrink-0" /> {explainFailed}
          </p>
        )}

        <div className="flex flex-wrap gap-2">
          {answer.result && answer.result.rows.length > 0 && !answer.summary && (
            <button
              onClick={async () => {
                setExplaining(true);
                setExplainFailed(null);
                try {
                  await onExplain();
                } catch (e) {
                  setExplainFailed(e instanceof Error ? e.message : String(e));
                } finally {
                  setExplaining(false);
                }
              }}
              disabled={explaining}
              title="Get a short summary of this result in simple words. Sends the result to Gemini and uses one free AI request."
              className={btn}
            >
              {explaining ? <LoaderCircle className="size-3.5 animate-spin" /> : <Sparkles className="size-3.5" />}
              {explaining ? "Explaining…" : "Explain this"}
            </button>
          )}
          {answer.result && !saving && (
            <button onClick={() => setSaving(true)} className="inline-flex items-center gap-1.5 rounded-lg btn-primary px-3 py-1.5 text-xs font-medium text-white">
              <Bookmark className="size-3.5" /> Save as report
            </button>
          )}
          {answer.result && (
            <button onClick={() => downloadExcel(answer.result!, answer.question, answer.sql)} className={btn}>
              <Download className="size-3.5" /> Excel
            </button>
          )}
          {answer.result && answer.sql && (
            <button
              onClick={async () => {
                try {
                  setKept(`Saved as table “${await onKeep()}”. You can now ask about it, combine it, or check it.`);
                } catch (e) {
                  setKept(e instanceof Error ? e.message : String(e));
                }
              }}
              disabled={Boolean(kept)}
              title="Keep this result as a new table (for example, a merged file)"
              className={btn}
            >
              <TableProperties className="size-3.5" /> Keep as table
            </button>
          )}
          {answer.result && answer.chart.type !== "none" && (
            <button onClick={() => setShowTable((s) => !s)} className={btn}>
              <Table2 className="size-3.5" /> {showTable ? "Chart" : "Table"}
            </button>
          )}
          {answer.sql && (
            <button onClick={() => setShowSql((s) => !s)} className={btn}>
              <CodeXml className="size-3.5" /> {showSql ? "Hide SQL" : "SQL"}
            </button>
          )}
        </div>

        {kept && <p className="text-xs text-emerald-800 bg-emerald-50 rounded-lg px-2.5 py-1.5">{kept}</p>}

        {saving && answer.result && (
          <SaveReportPanel answer={{ ...answer, result: answer.result }} tables={tables} email={email} onClose={() => setSaving(false)} />
        )}

        {showSql && (
          <div className="space-y-2">
            <textarea
              value={sql}
              onChange={(e) => setSql(e.target.value)}
              rows={Math.min(14, sql.split("\n").length + 1)}
              className="w-full font-mono text-xs rounded-lg border border-zinc-200 p-3 bg-zinc-50"
            />
            <button onClick={() => onRerun(sql)} className="rounded-lg btn-primary text-white text-xs font-medium px-3 py-1.5">
              Run edited SQL
            </button>
          </div>
        )}
      </section>
    </article>
  );
}

/** "Checked ✓" or "Please verify ⚠", with the short reasons behind it. */
function TrustLabel({ check }: { check: AnswerCheck }) {
  const [open, setOpen] = useState(check.status === "verify");
  const ok = check.status === "checked";
  return (
    <div className="mt-2">
      <button
        onClick={() => setOpen((o) => !o)}
        title={ok ? "The app re-counted the key numbers from your file and they match" : "Something in this answer needs a quick look"}
        className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium ${
          ok ? "bg-emerald-50 text-emerald-800" : "bg-amber-50 text-amber-800"
        }`}
      >
        {ok ? <CircleCheck className="size-3.5" /> : <TriangleAlert className="size-3.5" />}
        {ok ? "Checked ✓" : "Please verify ⚠"}
      </button>
      {open && check.reasons.length > 0 && (
        <ul className={`mt-1.5 space-y-0.5 text-xs ${ok ? "text-zinc-500" : "text-amber-900"}`}>
          {check.reasons.map((r) => (
            <li key={r}>• {r}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
