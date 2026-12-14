"use client";

import { useRef, useState } from "react";
import { DataTable } from "./DataTable";
import { ResultChart, resolveChart } from "./ResultChart";
import { downloadExcel } from "@/lib/data/export";
import { dropTable, loadFile, loadGoogleSheet } from "@/lib/data/load";
import { quoteIdent, runQuery } from "@/lib/data/duckdb";
import type { ChartSpec, QueryResult, TableInfo } from "@/lib/data/types";

interface Answer {
  question: string;
  title: string;
  explanation: string;
  sql: string;
  chart: ChartSpec;
  result: QueryResult | null;
  error: string | null;
}

const EXAMPLES = [
  "Show total sales by month",
  "Top 10 customers by revenue",
  "How many records are there per status?",
  "Find duplicate phone numbers",
];

/** Allows only one read-only query, so the AI can never change the loaded data. */
function checkReadOnly(sql: string): string | null {
  const body = sql.trim().replace(/;\s*$/, "");
  if (!/^(select|with)\b/i.test(body)) return "Only SELECT queries are allowed.";
  if (body.includes(";")) return "Only one query at a time is allowed.";
  if (/\b(insert|update|delete|drop|alter|create|attach|copy|install|load|pragma|export)\b/i.test(body.replace(/'[^']*'/g, ""))) {
    return "This query tries to change data, which is not allowed.";
  }
  return null;
}

export function Workspace({ email }: { email: string | null }) {
  const [tables, setTables] = useState<TableInfo[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [sheetUrl, setSheetUrl] = useState("");
  const [preview, setPreview] = useState<{ table: string; result: QueryResult } | null>(null);
  const [question, setQuestion] = useState("");
  const [answers, setAnswers] = useState<Answer[]>([]);
  const [asking, setAsking] = useState(false);
  const taken = useRef(new Set<string>());

  async function addTables(load: () => Promise<TableInfo[]>, label: string) {
    setBusy(label);
    setLoadError(null);
    try {
      const added = await load();
      if (added.length === 0) throw new Error("No data found in that file.");
      setTables((prev) => [...prev, ...added]);
      await showPreview(added[0].name);
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  async function onFiles(files: FileList | null) {
    if (!files) return;
    for (const file of Array.from(files)) {
      await addTables(() => loadFile(file, taken.current), `Reading ${file.name}…`);
    }
  }

  async function showPreview(name: string) {
    const result = await runQuery(`SELECT * FROM ${quoteIdent(name)} LIMIT 100`);
    setPreview({ table: name, result });
  }

  async function removeTable(name: string) {
    await dropTable(name);
    taken.current.delete(name);
    setTables((prev) => prev.filter((t) => t.name !== name));
    if (preview?.table === name) setPreview(null);
  }

  async function callAi(q: string, previous?: { sql: string; error: string }) {
    const payload = {
      question: q,
      previous,
      tables: await Promise.all(
        tables.map(async (t) => ({
          name: t.name,
          rowCount: t.rowCount,
          columns: t.columns,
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
    return body as { kind: "query" | "text"; sql: string; explanation: string; title: string; chart: ChartSpec };
  }

  async function execSafely(sql: string): Promise<{ result: QueryResult | null; error: string | null }> {
    const blocked = checkReadOnly(sql);
    if (blocked) return { result: null, error: blocked };
    try {
      return { result: await runQuery(sql.trim().replace(/;\s*$/, "")), error: null };
    } catch (e) {
      return { result: null, error: e instanceof Error ? e.message : String(e) };
    }
  }

  async function ask(q: string) {
    if (!q.trim() || tables.length === 0) return;
    setAsking(true);
    try {
      let ai = await callAi(q);
      if (ai.kind === "text" || !ai.sql.trim()) {
        setAnswers((prev) => [{ question: q, ...ai, sql: "", chart: { type: "none", x: null, y: [] }, result: null, error: null }, ...prev]);
        setQuestion("");
        return;
      }
      let run = await execSafely(ai.sql);
      if (run.error) {
        // One automatic retry: show the AI its error and let it fix the SQL.
        ai = await callAi(q, { sql: ai.sql, error: run.error });
        run = await execSafely(ai.sql);
      }
      const chart = run.result ? resolveChart(ai.chart, run.result) : ai.chart;
      setAnswers((prev) => [{ question: q, ...ai, chart, ...run }, ...prev]);
      setQuestion("");
    } catch (e) {
      setAnswers((prev) => [
        { question: q, title: "Could not answer", explanation: "", sql: "", chart: { type: "none", x: null, y: [] }, result: null, error: e instanceof Error ? e.message : String(e) },
        ...prev,
      ]);
    } finally {
      setAsking(false);
    }
  }

  async function rerun(index: number, sql: string) {
    const run = await execSafely(sql);
    setAnswers((prev) =>
      prev.map((a, i) =>
        i === index ? { ...a, sql, ...run, chart: run.result ? resolveChart(a.chart, run.result) : a.chart } : a,
      ),
    );
  }

  return (
    <div className="flex-1 flex flex-col">
      <header className="flex items-center justify-between px-6 py-3 border-b border-zinc-200 bg-white">
        <div className="font-semibold text-lg">📊 Analyst</div>
        <div className="flex items-center gap-4 text-sm text-zinc-600">
          {email && <span>{email}</span>}
          <form action="/auth/signout" method="post">
            <button className="underline hover:text-zinc-900">Sign out</button>
          </form>
        </div>
      </header>

      <div className="flex-1 grid lg:grid-cols-[340px_1fr]">
        {/* Data sources */}
        <aside className="border-r border-zinc-200 bg-zinc-50 p-5 space-y-5">
          <section>
            <h2 className="font-semibold mb-2">1. Add your data</h2>
            <label
              className="block border-2 border-dashed border-zinc-300 rounded-lg p-5 text-center text-sm text-zinc-600 cursor-pointer hover:border-blue-400 bg-white"
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                onFiles(e.dataTransfer.files);
              }}
            >
              <input type="file" multiple accept=".xlsx,.xlsm,.csv,.tsv,.txt,.xls" className="hidden" onChange={(e) => onFiles(e.target.files)} />
              Drop Excel or CSV files here
              <br />
              <span className="text-blue-600 underline">or click to choose</span>
            </label>
            <form
              className="mt-3 flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (sheetUrl.trim()) addTables(() => loadGoogleSheet(sheetUrl, taken.current), "Reading Google Sheet…").then(() => setSheetUrl(""));
              }}
            >
              <input
                value={sheetUrl}
                onChange={(e) => setSheetUrl(e.target.value)}
                placeholder="Paste a Google Sheet link"
                className="flex-1 min-w-0 rounded-md border border-zinc-300 px-2 py-1.5 text-sm bg-white"
              />
              <button className="rounded-md bg-zinc-800 text-white text-sm px-3">Add</button>
            </form>
            <p className="text-xs text-zinc-500 mt-1">The sheet must be shared as “Anyone with the link”.</p>
            {busy && <p className="text-sm text-blue-700 mt-2">{busy}</p>}
            {loadError && <p className="text-sm text-red-600 mt-2">{loadError}</p>}
          </section>

          {tables.length > 0 && (
            <section>
              <h2 className="font-semibold mb-2">Your tables</h2>
              <ul className="space-y-2">
                {tables.map((t) => {
                  const c = t.cleaning;
                  const fixes = [
                    c.emptyRowsRemoved && `${c.emptyRowsRemoved} empty rows removed`,
                    c.duplicateRowsRemoved && `${c.duplicateRowsRemoved} duplicate rows removed`,
                    c.emptyColumnsRemoved && `${c.emptyColumnsRemoved} empty columns removed`,
                    c.numbersFixed && `${c.numbersFixed} numbers fixed (₹, commas)`,
                    c.datesFixed && `${c.datesFixed} dates standardized`,
                    c.blanksStandardized && `${c.blanksStandardized} “NA/-” values blanked`,
                    c.renamedColumns.length && `${c.renamedColumns.length} column names tidied`,
                  ].filter(Boolean);
                  return (
                    <li key={t.name} className={`rounded-lg border bg-white p-3 text-sm ${preview?.table === t.name ? "border-blue-400" : "border-zinc-200"}`}>
                      <div className="flex justify-between gap-2">
                        <button className="font-mono font-medium text-left break-all hover:underline" onClick={() => showPreview(t.name)}>
                          {t.name}
                        </button>
                        <button className="text-zinc-400 hover:text-red-600" title="Remove" onClick={() => removeTable(t.name)}>
                          ✕
                        </button>
                      </div>
                      <div className="text-xs text-zinc-500">
                        {t.rowCount.toLocaleString()} rows · {t.columns.length} columns · {t.source}
                      </div>
                      {fixes.length > 0 && (
                        <details className="mt-1 text-xs text-emerald-700">
                          <summary className="cursor-pointer">✓ Auto-cleaned</summary>
                          <ul className="list-disc ml-4 mt-1">
                            {fixes.map((f) => (
                              <li key={String(f)}>{f}</li>
                            ))}
                          </ul>
                        </details>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
        </aside>

        {/* Ask + results */}
        <main className="p-6 space-y-6 min-w-0">
          <section>
            <h2 className="font-semibold mb-2">2. Ask a question in plain English</h2>
            <form
              className="flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                ask(question);
              }}
            >
              <input
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                disabled={tables.length === 0 || asking}
                placeholder={tables.length ? "e.g. Total sales by region for last month" : "Add data first"}
                className="flex-1 rounded-lg border border-zinc-300 px-3 py-2 disabled:bg-zinc-100"
              />
              <button disabled={tables.length === 0 || asking || !question.trim()} className="rounded-lg bg-blue-600 text-white px-5 disabled:opacity-50">
                {asking ? "Thinking…" : "Ask"}
              </button>
            </form>
            {tables.length > 0 && answers.length === 0 && (
              <div className="flex flex-wrap gap-2 mt-3">
                {EXAMPLES.map((ex) => (
                  <button key={ex} onClick={() => setQuestion(ex)} className="text-xs rounded-full border border-zinc-300 px-3 py-1 hover:bg-zinc-100">
                    {ex}
                  </button>
                ))}
              </div>
            )}
          </section>

          {answers.map((a, i) => (
            <AnswerCard key={answers.length - i} answer={a} onRerun={(sql) => rerun(i, sql)} />
          ))}

          {preview && (
            <section>
              <h2 className="font-semibold mb-2">
                Preview: <span className="font-mono">{preview.table}</span>
              </h2>
              <DataTable columns={preview.result.columns} rows={preview.result.rows} limit={100} />
            </section>
          )}

          {tables.length === 0 && !busy && (
            <div className="text-zinc-500 text-sm border border-dashed border-zinc-300 rounded-lg p-8 text-center">
              Your files stay on this computer. Only column names and a few sample rows per table are sent to the AI to write the query.
            </div>
          )}
        </main>
      </div>
    </div>
  );
}

function AnswerCard({ answer, onRerun }: { answer: Answer; onRerun: (sql: string) => void }) {
  const [sql, setSql] = useState(answer.sql);
  const [showSql, setShowSql] = useState(false);

  return (
    <section className="rounded-xl border border-zinc-200 bg-white p-5 space-y-4 shadow-sm">
      <div>
        <p className="text-xs text-zinc-500">You asked: {answer.question}</p>
        <h3 className="text-lg font-semibold">{answer.title}</h3>
        {answer.explanation && <p className="text-sm text-zinc-600 whitespace-pre-line">{answer.explanation}</p>}
      </div>

      {answer.error && <p className="text-sm text-red-600 bg-red-50 rounded-md p-3">{answer.error}</p>}

      {answer.result && (
        <>
          <ResultChart spec={answer.chart} result={answer.result} />
          <DataTable columns={answer.result.columns} rows={answer.result.rows} />
        </>
      )}

      <div className="flex flex-wrap gap-2">
        {answer.result && (
          <button onClick={() => downloadExcel(answer.result!, answer.question, answer.sql)} className="rounded-md bg-emerald-600 text-white text-sm px-3 py-1.5">
            ⬇ Download Excel
          </button>
        )}
        {answer.sql && (
          <button onClick={() => setShowSql((s) => !s)} className="rounded-md border border-zinc-300 text-sm px-3 py-1.5">
            {showSql ? "Hide SQL" : "Show SQL"}
          </button>
        )}
      </div>

      {showSql && (
        <div className="space-y-2">
          <textarea value={sql} onChange={(e) => setSql(e.target.value)} rows={Math.min(14, sql.split("\n").length + 1)} className="w-full font-mono text-xs rounded-md border border-zinc-300 p-3 bg-zinc-50" />
          <button onClick={() => onRerun(sql)} className="rounded-md bg-zinc-800 text-white text-sm px-3 py-1.5">
            Run edited SQL
          </button>
        </div>
      )}
    </section>
  );
}
