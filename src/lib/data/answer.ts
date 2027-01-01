"use client";

import type { NumberCheck } from "@/lib/ask-core";
import { chartNote, needsMoreRows, resolveChart, wantedChart, withoutChartClaims } from "@/lib/charts/resolve";
import { asksDifference, asksOneNumber, checkAnswer, explainDbError, preflight, uninvitedFilters, type AnswerCheck } from "./answer-check";
import { linkHints } from "./combine";
import { quoteIdent, runLimitedQuery, runQuery } from "./duckdb";
import type { ChartSpec, QueryResult, TableInfo } from "./types";

/**
 * Answering one question from start to finish: ask Gemini for the SQL, check it is safe, run it here,
 * let Gemini fix it once if it fails, re-count the key numbers, and pick the chart.
 * Used by the Ask page and by the 100-question accuracy test, so the test measures the real thing.
 */

export interface PastQuestion {
  question: string;
  sql: string;
  rowCount: number;
  columns: string[];
}

export interface AskOptions {
  /** The last few questions, so a follow-up ("give me a pie chart") is understood. */
  history?: PastQuestion[];
  /** Tables earlier answers used that aren't loaded now. */
  missing?: string[];
  /** A saved report format to follow: same layout, on the current data. */
  format?: { title: string; sql: string; notes: string };
}

export interface Answered {
  title: string;
  explanation: string;
  sql: string;
  chart: ChartSpec;
  result: QueryResult | null;
  error: string | null;
  checks?: NumberCheck[];
  check?: AnswerCheck | null;
  chartNote?: string | null;
}

/** The free Gemini limit was reached: waiting helps, asking differently doesn't. */
export class AiLimitError extends Error {}

type AiReply = { kind: "query" | "text"; sql: string; explanation: string; title: string; chart: ChartSpec; checks?: NumberCheck[] };

async function callAi(q: string, tables: TableInfo[], { history, missing, format }: AskOptions, previous?: { sql: string; error: string }): Promise<AiReply> {
  const payload = {
    question: q,
    previous: previous && { sql: previous.sql.slice(0, 10_000), error: previous.error.slice(0, 2000) },
    template: format ? { title: format.title, sql: format.sql, notes: format.notes } : undefined,
    links: linkHints(tables),
    missing: format ? undefined : missing?.slice(0, 30),
    // Not for formats: those carry their own SQL.
    history: format ? undefined : history,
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
  if (!res.ok) throw new (body.limit ? AiLimitError : Error)(body.error ?? "The AI request failed.");
  return body as AiReply;
}

/** What the query did that the question didn't ask for: in words for the AI (to fix it) and for the person. */
function missesQuestion(q: string, sql: string, result: QueryResult, tables: TableInfo[], history: PastQuestion[] = [], forChart = false): { ai: string; person: string }[] {
  const out: { ai: string; person: string }[] = [];
  const rows = result.rows.length;
  if (!forChart && rows > 1 && asksOneNumber(q)) {
    out.push({
      ai: `The query ran but returned ${rows} rows. The question asks for ONE number over everything it names, not a split. Return exactly 1 row with that number (add up, count or average the raw rows directly, without GROUP BY).`,
      person: `The question asks for one number, but this answer is split into ${rows} rows. Ask for “one total”, or add them up.`,
    });
  } else if (!forChart && rows > 1 && rows < 4 && asksDifference(q)) {
    out.push({
      ai: `The query ran but returned ${rows} rows without the difference. Return exactly 1 row: both numbers and the difference in its own column.`,
      person: "The question asks for a difference, but this answer only shows the separate numbers.",
    });
  }
  const said = [q, ...history.flatMap((h) => [h.question, h.sql])].join("\n");
  for (const f of uninvitedFilters(said, sql, tables)) {
    const column = f.column.replace(/_/g, " ");
    out.push({
      ai: `The query ${f.not ? "leaves out" : "keeps only"} rows where "${f.column}" is '${f.value}', but the question doesn't mention that. Remove this condition, here and in the checks, unless the question's own words mean it.`,
      person: f.not ? `It leaves out rows where ${column} is “${f.value}”, which your question doesn't mention.` : `It counts only rows where ${column} is “${f.value}”, which your question doesn't mention.`,
    });
  }
  return out;
}

/** Safety check, then runs the query, then re-counts the key numbers from the raw files. */
export async function execSafely(
  sql: string,
  checks: NumberCheck[] = [],
  tables: TableInfo[],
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

/** Throws when the AI can't be reached; a query that fails comes back as an answer with an error. */
export async function answerQuestion(q: string, tables: TableInfo[], options: AskOptions = {}): Promise<Answered> {
  const { format, missing = [] } = options;
  let ai = await callAi(q, tables, options);
  if (ai.kind === "text" || !ai.sql.trim()) {
    return { title: ai.title, explanation: ai.explanation, sql: "", chart: { type: "none", x: null, y: [] }, result: null, error: null };
  }
  let run = await execSafely(ai.sql, ai.checks, tables);
  if (run.error) {
    // One automatic retry: show the AI its error and let it fix the SQL.
    ai = await callAi(q, tables, options, { sql: ai.sql, error: run.error });
    run = await execSafely(ai.sql, ai.checks, tables);
  }
  const wanted = format ? null : wantedChart(q);
  if (wanted && run.result?.rows.length === 1) {
    // They asked for a chart but one row can't be drawn: ask once more, for the breakdown.
    try {
      const ai2 = await callAi(q, tables, options, { sql: ai.sql, error: needsMoreRows(wanted) });
      const run2 = ai2.sql.trim() ? await execSafely(ai2.sql, ai2.checks, tables) : null;
      if (run2?.result && run2.result.rows.length > 1) [ai, run] = [ai2, run2];
    } catch {
      /* keep the first answer; the note below says why there is no chart */
    }
  }
  const misses = () => (run.result && !format ? missesQuestion(q, ai.sql, run.result, tables, options.history, Boolean(wanted)) : []);
  const before = misses();
  if (before.length) {
    // The numbers may be right and still not answer the question (three months instead of one total): ask once more.
    try {
      const ai2 = await callAi(q, tables, options, { sql: ai.sql, error: before.map((m) => m.ai).join(" ") });
      const run2 = ai2.sql.trim() ? await execSafely(ai2.sql, ai2.checks, tables) : null;
      if (run2?.result?.rows.length) {
        const first = [ai, run] as const;
        [ai, run] = [ai2, run2];
        if (misses().length >= before.length) [ai, run] = first;
      }
    } catch {
      /* keep the first answer, with the warning below */
    }
    const left = misses();
    if (left.length) run.check = { status: "verify", reasons: [...left.map((m) => m.person), ...(run.check?.status === "verify" ? run.check.reasons : [])] };
  }
  const chart = run.result ? resolveChart(ai.chart, run.result, wanted) : ai.chart;
  const note = run.result ? chartNote(wanted, chart, run.result, missing) : null;
  return {
    title: ai.title,
    sql: ai.sql,
    checks: ai.checks,
    explanation: run.error ? "" : note ? withoutChartClaims(ai.explanation) : ai.explanation,
    chart,
    chartNote: note,
    ...run,
  };
}
