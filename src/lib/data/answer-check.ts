import type { NumberCheck } from "@/lib/ask-core";
import { checkReadOnly, stripSemicolon } from "./sql-guard";
import type { Cell, ColumnInfo, QueryResult } from "./types";

/**
 * Checks on an AI answer, done by code (no second AI call):
 *  1. Safety check before the query runs: read-only, only the user's tables, and a warning when the
 *     query may leave rows out (an inner join, or a LIMIT that cuts the list).
 *  2. Number check after it runs: the key numbers are re-counted straight from one raw table, with a
 *     simple query the app writes itself, and compared with the answer.
 * The result is a trust label: "Checked ✓" or "Please verify ⚠", with short plain reasons.
 *
 * Works in the browser (DuckDB WASM) and on Node (tests), since the query runner is passed in.
 */

export type Runner = (sql: string) => Promise<QueryResult>;

export interface AnswerCheck {
  status: "checked" | "verify";
  /** Short plain reasons shown under the label. */
  reasons: string[];
}

export interface Preflight {
  /** Set when the query must not run. */
  blocked: string | null;
  /** Things that may make the answer leave rows out. */
  warnings: string[];
  /** The LIMIT at the end of the query, if any. */
  limit: number | null;
}

export interface TableShape {
  name: string;
  columns: ColumnInfo[];
}

const stripStrings = (sql: string) => sql.replace(/'(?:[^']|'')*'/g, "''");

/** The names a query reads FROM or JOINs (quoted or plain), minus its own WITH names. */
export function referencedTables(sql: string): string[] {
  const body = stripStrings(sql);
  const names = new Set<string>();
  const ident = String.raw`("(?:[^"]|"")+"|[A-Za-z_][\w$]*)(?:\s*\.\s*("(?:[^"]|"")+"|[A-Za-z_][\w$]*))?`;
  // FROM inside EXTRACT(x FROM d), TRIM(... FROM x), SUBSTRING(x FROM 1) and IS DISTINCT FROM is not a table.
  const re = new RegExp(String.raw`\b(from|join)\s+` + ident + String.raw`(\s*\()?`, "gi");
  for (const m of body.matchAll(re)) {
    if (m[4]) continue; // a table function like range(…)
    const before = body.slice(0, m.index).toLowerCase();
    if (m[1].toLowerCase() === "from" && insideCall(before)) continue;
    const raw = m[3] ?? m[2];
    names.add(raw.startsWith('"') ? raw.slice(1, -1).replace(/""/g, '"') : raw);
  }
  const ctes = new Set<string>();
  for (const m of body.matchAll(/(?:\bwith(?:\s+recursive)?|,)\s*("(?:[^"]|"")+"|[A-Za-z_][\w$]*)\s*(?:\([^)]*\)\s*)?as\s*(?:not\s+)?(?:materialized\s*)?\(/gi)) {
    const raw = m[1];
    ctes.add((raw.startsWith('"') ? raw.slice(1, -1) : raw).toLowerCase());
  }
  return [...names].filter((n) => !ctes.has(n.toLowerCase()));
}

/** True when this FROM belongs to IS DISTINCT FROM or to a call like EXTRACT(year FROM d) / TRIM(x FROM y). */
function insideCall(before: string): boolean {
  if (/\bdistinct\s*$/i.test(before)) return true;
  let depth = 0;
  for (let i = before.length - 1; i >= 0; i--) {
    const ch = before[i];
    if (ch === ")") depth++;
    else if (ch === "(") {
      if (depth === 0) return /\b(extract|trim|substring|substr|overlay|position)\s*$/i.test(before.slice(0, i));
      depth--;
    }
  }
  return false;
}

/** Tables earlier answers were made from that aren't loaded any more (removed, or not on this device yet). */
export function missingTables(sqls: string[], tables: { name: string }[]): string[] {
  const known = new Set(tables.map((t) => t.name.toLowerCase()));
  return [...new Set(sqls.flatMap(referencedTables).map((n) => n.toLowerCase()))].filter((n) => !known.has(n));
}

const ONE_NUMBER = /^(?:(?:so|ok|okay|and|please|tell me|give me|calculate|find)[\s,]+)*(?:the\s+)?(?:how (?:much|many)|what(?:'s|’s| is| was| were| are)?\s+(?:the\s+|our\s+)*(?:total|overall|sum|combined|number|count|average)|(?:total|overall|sum|combined|number|count|average)\b)/i;
/** Words that ask for a split, a list, a comparison or a chart, or that lean on an earlier question. */
const SEVERAL =
  /\b(?:by|per|each|every|all|wise|daily|weekly|monthly|quarterly|yearly|split|break ?down|broken|list|show|top|bottom|which|who|trend|compar\w*|vs|versus|differ\w*|various|change[ds]?|growth|grow|respectively|separate\w*|charts?|graphs?|now|same|instead|also|too|that|those|these|them|it|months|weeks|days|years|quarters|regions|categories|departments|branches|cities|states)\b|\w-?wise\b/i;

/**
 * True when the question asks for one number ("total sales from January to March"), so an answer with several rows
 * misses the point even when each row is right. Only for clear cases: a split nobody asked for is better than
 * a split that was asked for and is taken away.
 */
export function asksOneNumber(question: string): boolean {
  const q = question.trim().replace(/\bbetween\b(.{1,40}?)\band\b/gi, "between$1to").replace(/,?\s*both\b.*$/i, "");
  // "in West and East", "2025 and 2026" or "Jan, Feb, March" may well mean a number each.
  return ONE_NUMBER.test(q) && q.split(",").length < 3 && !SEVERAL.test(q) && !/\band\b|&/i.test(q.replace(/^(?:\s*and\b)/i, ""));
}

/** "What is the difference in sales between December 2026 and December 2025?" The two numbers alone are not the answer. */
export function asksDifference(question: string): boolean {
  const q = question.trim();
  return /^(?:(?:and|please|tell me|give me|calculate|find)\s+)*(?:what(?:'s|’s| is| was)?\s+)?(?:the\s+)?(?:total\s+)?difference\b.*\b(?:between|from)\b/i.test(q) && !/\b(?:by|per|each|every|all|list|show)\b|wise\b|\b(?:month|dai|week|quarter|year)ly\b/i.test(q);
}

/** How many letters to change to turn one word into the other. */
function editDistance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}

/**
 * Conditions on a text column whose value nobody mentioned, like status = 'delivered' for "total sales in October".
 * The re-count can't notice these, since the AI gives it the same condition. `said` is the question plus anything it
 * may lean on (earlier questions and their SQL). Spelling mistakes are fine; questions in Hindi letters are skipped,
 * because names are written differently there.
 */
export function uninvitedFilters(said: string, sql: string, tables: TableShape[]): { column: string; value: string; not: boolean }[] {
  if (/[^\u0000-\u024f\u2000-\u20ff]/.test(said)) return [];
  const words = said.toLowerCase().match(/[a-z]{2,}/g) ?? [];
  const known = (value: string) =>
    (value.toLowerCase().match(/[a-z]{3,}/g) ?? []).some((v) =>
      words.some((w) => w === v || (w.length > 3 && v.length > 3 && w.slice(0, 4) === v.slice(0, 4)) || (w.length > 2 && editDistance(w, v) <= Math.floor(Math.max(w.length, v.length) / 3))),
    );
  const text = new Set(tables.flatMap((t) => t.columns.filter((c) => /char|text|string/i.test(c.type)).map((c) => c.name.toLowerCase())));
  // CASE and FILTER only fill one column, they don't drop any rows.
  const body = sql.replace(/\bcase\b[\s\S]*?\bend\b/gi, " ").replace(/\bfilter\s*\(\s*where(?:[^()]|\([^()]*\))*\)/gi, " ");
  const found: { column: string; value: string; not: boolean }[] = [];
  const re = /(?:"([^"]+)"|\b([A-Za-z_]\w*))\s*(?:\s+as\s+varchar\s*)?\)*\s*(=|<>|!=|\bnot\s+i?like\b|\bi?like\b|\bnot\s+in\b|\bin\b)\s*\(?\s*((?:(?:lower|upper|trim)\s*\(\s*)*'(?:[^']|'')*'\)*(?:\s*,\s*(?:(?:lower|upper|trim)\s*\(\s*)*'(?:[^']|'')*'\)*)*)/gi;
  for (const m of body.matchAll(re)) {
    const column = m[1] ?? m[2];
    if (!text.has(column.toLowerCase())) continue;
    const values = [...m[4].matchAll(/'((?:[^']|'')*)'/g)].map((v) => v[1].replace(/''/g, "'").replace(/%/g, "").trim());
    // Codes and very short values (Y, N, S26-0421) can't be judged by their letters.
    if (!values.length || values.some((v) => !/^[a-z][a-z .&'-]{2,}$/i.test(v)) || values.some(known)) continue;
    found.push({ column, value: values.join(", "), not: /^(?:<>|!=|not)/i.test(m[3]) });
  }
  return found;
}

/** 1. Safety check, before the query runs. */
export function preflight(sql: string, tables: TableShape[]): Preflight {
  const blocked = checkReadOnly(sql);
  if (blocked) return { blocked, warnings: [], limit: null };

  const known = new Set(tables.map((t) => t.name.toLowerCase()));
  const unknown = referencedTables(sql).filter((n) => !known.has(n.toLowerCase()));
  if (unknown.length) {
    return {
      blocked: `This needs data that isn't loaded right now: ${unknown.join(", ")}. Add ${unknown.length > 1 ? "those files" : "that file"} again under “Your data”, then ask once more.`,
      warnings: [],
      limit: null,
    };
  }

  const body = stripStrings(stripSemicolon(sql));
  const warnings: string[] = [];
  const joins = [...body.matchAll(/\b((?:natural\s+)?(?:left|right|full|cross|semi|anti|asof|positional|inner)?\s*(?:outer\s+)?)join\b/gi)];
  if (joins.some((m) => !/\b(left|right|full|cross|semi|anti|asof|positional)\b/i.test(m[1]))) {
    warnings.push("It joins files with an inner join, so rows with no match in the other file are left out.");
  }
  const limitMatch = body.match(/\blimit\s+(\d+)\s*(?:offset\s+\d+\s*)?$/i);
  return { blocked: null, warnings, limit: limitMatch ? Number(limitMatch[1]) : null };
}

/** Turns DuckDB's error into plain words when the AI used a name that isn't in the files. */
export function explainDbError(message: string): string {
  const col = message.match(/Referenced column "?([^"\s]+)"? not found/i) ?? message.match(/column "?([^"\s]+)"? (?:does not exist|not found)/i);
  if (col) return `The query used a column that isn't in your file ("${col[1]}"). ${message}`;
  const tab = message.match(/Table with name "?([^"\s]+)"? does not exist/i);
  if (tab) return `The query used a table that isn't in your files ("${tab[1]}"). ${message}`;
  return message;
}

const quote = (name: string) => `"${name.replace(/"/g, '""')}"`;

function toNumber(v: Cell): number | null {
  if (v === null || v === "") return null;
  if (typeof v === "number") return v;
  if (typeof v === "boolean") return v ? 1 : 0;
  const n = Number(String(v).replace(/,/g, ""));
  return Number.isFinite(n) ? n : null;
}

const keyOf = (v: Cell) => (v === null ? "(blank)" : String(v).trim().toLowerCase());

/** Two numbers agree when they differ by no more than rounding (2 decimals) could explain. */
function close(answer: number, expected: number, roundedValues = 1): boolean {
  const tolerance = Math.max(0.006 * roundedValues, Math.abs(expected) * 0.0005);
  return Math.abs(answer - expected) <= tolerance;
}

const fmt = (n: number) => (Number.isInteger(n) ? n.toLocaleString("en-IN") : n.toLocaleString("en-IN", { maximumFractionDigits: 2 }));

function findColumn(columns: ColumnInfo[], name: string): string | undefined {
  return columns.find((c) => c.name === name)?.name ?? columns.find((c) => c.name.toLowerCase() === name.toLowerCase())?.name;
}

function aggregate(check: NumberCheck, column: string | undefined): string | null {
  const col = column ? quote(column) : "";
  const num = `TRY_CAST(${col} AS DOUBLE)`;
  switch (check.measure) {
    case "count":
    case "rows":
      return "COUNT(*)";
    case "count_distinct":
      return column ? `COUNT(DISTINCT ${col})` : null;
    case "sum":
      return column ? `SUM(${num})` : null;
    case "avg":
      return column ? `AVG(${num})` : null;
    case "min":
      return column ? `MIN(${num})` : null;
    case "max":
      return column ? `MAX(${num})` : null;
  }
}

type CheckOutcome = { kind: "match"; text: string } | { kind: "mismatch"; text: string } | { kind: "skip" };

/** Re-counts one number from the raw table and compares it with the answer. */
async function runNumberCheck(
  check: NumberCheck,
  result: QueryResult,
  tables: TableShape[],
  pre: Preflight,
  run: Runner,
  sqlText: string,
): Promise<CheckOutcome> {
  const table = tables.find((t) => t.name.toLowerCase() === check.table.trim().toLowerCase());
  if (!table) return { kind: "skip" };
  const sourceCol = check.source_column.trim() ? findColumn(table.columns, check.source_column.trim()) : undefined;
  if (check.source_column.trim() && !sourceCol) return { kind: "skip" };
  const agg = aggregate(check, sourceCol);
  if (!agg) return { kind: "skip" };

  const filter = check.filter.trim();
  const groupBy = check.group_by.trim();
  const where = filter ? ` WHERE (${filter})` : "";
  const truncated = pre.limit !== null && result.rows.length >= pre.limit;

  // "rows": a list answer must have as many rows as the raw table has matching rows.
  if (check.measure === "rows") {
    if (truncated) return { kind: "skip" };
    const sql = `SELECT COUNT(*) AS v FROM ${quote(table.name)}${where}`;
    if (checkReadOnly(sql)) return { kind: "skip" };
    const expected = toNumber((await run(sql)).rows[0]?.v ?? null);
    if (expected === null) return { kind: "skip" };
    return expected === result.rows.length
      ? { kind: "match", text: `Row count matches the file (${fmt(expected)}).` }
      : { kind: "mismatch", text: `The answer lists ${fmt(result.rows.length)} rows, but the file has ${fmt(expected)} matching rows.` };
  }

  const resultCol = findColumn(result.columns, check.result_column.trim());
  if (!resultCol) return { kind: "skip" };
  const words = resultCol.replace(/_/g, " ");
  const label = words.charAt(0).toUpperCase() + words.slice(1);

  if (groupBy) {
    const groupCol = findColumn(result.columns, check.result_group_column.trim());
    if (!groupCol) return { kind: "skip" };
    const sql = `SELECT CAST((${groupBy}) AS VARCHAR) AS k, ${agg} AS v FROM ${quote(table.name)}${where} GROUP BY 1`;
    if (checkReadOnly(sql)) return { kind: "skip" };
    const expectedRows = (await run(sql)).rows;
    const expected = new Map(expectedRows.map((r) => [keyOf(r.k), toNumber(r.v)]));
    let compared = 0;
    for (const row of result.rows) {
      const got = toNumber(row[resultCol]);
      const want = expected.get(keyOf(row[groupCol]));
      if (want === undefined) {
        return { kind: "mismatch", text: `“${row[groupCol] ?? "(blank)"}” in the answer isn't found when re-counting from the file.` };
      }
      if (got === null || want === null) {
        if (got !== want) return { kind: "mismatch", text: `${label} for “${row[groupCol]}” is ${got ?? "blank"} but the file gives ${want ?? "blank"}.` };
        continue;
      }
      if (!close(got, want)) {
        return { kind: "mismatch", text: `${label} for “${row[groupCol]}” is ${fmt(got)} but re-counting the file gives ${fmt(want)}.` };
      }
      compared++;
    }
    if (!compared) return { kind: "skip" };
    // With no LIMIT or HAVING, every group in the file should be in the answer: fewer means some went missing.
    if (pre.limit === null && !/\bhaving\b|\bqualify\b/i.test(stripStrings(sqlText)) && result.rows.length < expectedRows.length) {
      const shown = new Set(result.rows.map((r) => keyOf(r[groupCol])));
      const lost = expectedRows.filter((r) => !shown.has(keyOf(r.k))).map((r) => r.k ?? "(blank)");
      if (lost.length) {
        return { kind: "mismatch", text: `Some groups are missing from the answer: ${lost.slice(0, 3).join(", ")}${lost.length > 3 ? "…" : ""}.` };
      }
    }
    return { kind: "match", text: `${label} re-counted from the file for ${compared === 1 ? "1 row" : `all ${compared} rows`}: matches.` };
  }

  // One number, or a total across all result rows.
  const sql = `SELECT ${agg} AS v FROM ${quote(table.name)}${where}`;
  if (checkReadOnly(sql)) return { kind: "skip" };
  const want = toNumber((await run(sql)).rows[0]?.v ?? null);
  const values = result.rows.map((r) => toNumber(r[resultCol])).filter((v): v is number => v !== null);
  if (want === null || !values.length) return { kind: "skip" };
  let got: number;
  if (result.rows.length === 1) got = values[0];
  else if ((check.measure === "sum" || check.measure === "count") && !truncated) got = values.reduce((a, b) => a + b, 0);
  else return { kind: "skip" };
  return close(got, want, values.length)
    ? { kind: "match", text: `${label} re-counted from the file: ${fmt(want)}, matches.` }
    : { kind: "mismatch", text: `${label} in the answer is ${fmt(got)}, but re-counting the file gives ${fmt(want)}.` };
}

/** 2 + 4. Runs the number checks after the query and gives the trust label. */
export async function checkAnswer({
  sql,
  result,
  checks,
  tables,
  run,
}: {
  sql: string;
  result: QueryResult;
  checks: NumberCheck[];
  tables: TableShape[];
  run: Runner;
}): Promise<AnswerCheck> {
  const pre = preflight(sql, tables);
  if (pre.blocked) return { status: "verify", reasons: [pre.blocked] };

  const reasons: string[] = [];
  let matched = 0;
  let mismatched = 0;
  for (const check of checks.slice(0, 3)) {
    let outcome: CheckOutcome;
    try {
      outcome = await runNumberCheck(check, result, tables, pre, run, sql);
    } catch {
      outcome = { kind: "skip" };
    }
    if (outcome.kind === "skip") continue;
    if (outcome.kind === "match") matched++;
    else mismatched++;
    reasons.push(outcome.text);
  }

  if (result.rows.length === 0) {
    return { status: "verify", reasons: ["No rows matched. Check the spelling of names, dates or codes in your question.", ...reasons] };
  }
  if (mismatched) return { status: "verify", reasons: reasons.filter((r) => !/matches\.?$/.test(r)).concat(pre.warnings) };
  if (pre.limit !== null && result.rows.length >= pre.limit) reasons.push(`Shows the first ${fmt(pre.limit)} rows only.`);
  const blankLabel = result.columns.length > 1 && result.rows.some((r) => r[result.columns[0].name] === null);
  if (blankLabel) reasons.push(`Some rows have a blank “${result.columns[0].name.replace(/_/g, " ")}”.`);
  // An inner join is fine when the numbers still match the raw file; otherwise ask the user to look.
  if (!matched) {
    return {
      status: "verify",
      reasons: [...pre.warnings, "The key numbers could not be re-counted from the file for this answer.", ...reasons],
    };
  }
  return { status: "checked", reasons: ["Safe, read-only query on your files.", ...reasons] };
}
