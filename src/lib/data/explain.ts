import type { Cell, QueryResult } from "./types";

/**
 * Prepares a finished result for the "Explain this" button. Only the first rows are sent to the AI;
 * totals, averages, highest and lowest are worked out here over ALL rows, so the AI never does the maths.
 */

export const EXPLAIN_MAX_ROWS = 50;
export const EXPLAIN_MAX_COLUMNS = 20;
const MAX_TEXT = 200;

export interface ExplainInput {
  question: string;
  title: string;
  rowCount: number;
  columns: string[];
  rows: Cell[][];
  facts: string[];
  /** The answer check's remarks, e.g. "Shows the first 1,000 rows only." */
  notes: string[];
}

const round = (n: number) => Math.round(n * 100) / 100;
const clip = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 1)}…` : s);
const tidy = (v: Cell): Cell => (typeof v === "number" ? round(v) : typeof v === "string" ? clip(v, MAX_TEXT) : v);

/** Total, average, highest and lowest of every number column, each with the row it belongs to. */
export function resultFacts(result: QueryResult): string[] {
  if (result.rows.length < 2) return [];
  const isNumeric = (name: string) =>
    result.rows.some((r) => typeof r[name] === "number") && result.rows.every((r) => r[name] === null || typeof r[name] === "number");
  const columns = result.columns.map((c) => c.name);
  const numeric = columns.filter(isNumeric).slice(0, EXPLAIN_MAX_COLUMNS);
  const label = columns.find((c) => !isNumeric(c));

  return numeric.map((name) => {
    const filled = result.rows.filter((r) => r[name] !== null);
    const values = filled.map((r) => r[name] as number);
    const total = values.reduce((a, b) => a + b, 0);
    const extreme = (value: number) => {
      const same = filled.filter((r) => r[name] === value);
      if (!label) return `${round(value)}`;
      const names = same.slice(0, 3).map((r) => clip(String(r[label] ?? "(blank)"), 60)).join(", ");
      return `${round(value)} (${names}${same.length > 3 ? ` and ${same.length - 3} more` : ""})`;
    };
    const high = values.reduce((a, b) => Math.max(a, b));
    const low = values.reduce((a, b) => Math.min(a, b));
    const blanks = result.rows.length - values.length;
    return `${name}: total ${round(total)}, average ${round(total / values.length)}, highest ${extreme(high)}, lowest ${extreme(low)}${blanks ? `, ${blanks} blank` : ""}`;
  });
}

export function buildExplainInput(question: string, title: string, result: QueryResult, notes: string[] = []): ExplainInput {
  const columns = result.columns.slice(0, EXPLAIN_MAX_COLUMNS).map((c) => c.name);
  return {
    question: clip(question, 2000),
    title: clip(title, 200),
    rowCount: result.rows.length,
    columns: columns.map((c) => clip(c, MAX_TEXT)),
    rows: result.rows.slice(0, EXPLAIN_MAX_ROWS).map((r) => columns.map((c) => tidy(r[c]))),
    facts: resultFacts(result).map((f) => clip(f, 1000)),
    notes: notes.slice(0, 10).map((n) => clip(n, 500)),
  };
}
