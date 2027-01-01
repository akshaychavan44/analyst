import type { Cell, QueryResult } from "@/lib/data/types";
import questions from "./questions.json";

/**
 * The 100-question accuracy test: questions on the demo workbook whose right answers were worked out
 * separately (with Python, from the data the workbook was made from). scripts/test-accuracy.ts also runs a
 * hand-written query for each, before every build, to prove the answer key fits the demo file.
 */
export interface Expect {
  /** One number. */
  value?: number;
  /** How many: one number, or a list with that many rows. */
  count?: number;
  /** One number for each label. "Deepak Iyer|C-029": either name is fine. */
  groups?: Record<string, number>;
  /** The winner: must be on the first row. */
  top?: string;
  /** Exactly these, in any order. */
  list?: string[];
  /** 92.61 may also be given as 0.9261. */
  percent?: boolean;
  /** A difference may be given as plus or minus. */
  either_sign?: boolean;
}

export interface AccuracyQuestion {
  id: number;
  topic: string;
  question: string;
  expect: Expect;
  /** A query that gives the right answer, to test the answer key without the AI. */
  sql: string;
}

export const QUESTIONS = questions as unknown as AccuracyQuestion[];
/** The demo workbook is loaded under this name, so its tables match the queries in questions.json. */
export const TEST_FILE = "Demo_Traders.xlsx";

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const plain = (v: unknown) => String(v ?? "").trim().toLowerCase().replace(/\s+/g, " ");

/** All the ways an answer may write a label: "2026-10" is also "October 2026", "Oct" or 2026-10-01. */
function spellings(label: string): string[] {
  const out = label.split("|").map(plain);
  const month = label.match(/^(\d{4})-(\d{2})$/);
  if (month) {
    const [, y, m] = month;
    const long = MONTHS[Number(m) - 1];
    const short = long.slice(0, 3);
    out.push(`${y}-${m}-01`, `${y}-${m}-01 00:00:00`, String(Number(m)), m, `${m}/${y}`, `${m}-${y}`);
    for (const name of [long, short]) out.push(name, `${name} ${y}`, `${name}-${y}`, `${name} ${y.slice(2)}`, `${name}-${y.slice(2)}`, `${y}-${name}`, `${y} ${name}`);
  }
  const quarter = label.match(/^Q(\d)$/);
  if (quarter) for (const y of ["2026", ""]) out.push(...[`${y}-q${quarter[1]}`, `${y} q${quarter[1]}`, `q${quarter[1]} ${y}`, `q${quarter[1]}-${y}`, `${y}q${quarter[1]}`, quarter[1]].map((s) => s.trim()));
  return out;
}

const number = (v: Cell | undefined): number | null => {
  if (typeof v === "number") return v;
  if (typeof v !== "string" || !v.trim()) return null;
  const n = Number(v.replace(/[,₹%\s]/g, ""));
  return Number.isFinite(n) ? n : null;
};

function near(v: number | null, want: number, e: Expect): boolean {
  if (v === null) return false;
  const close = (a: number, b: number) => Math.abs(a - b) <= Math.max(0.011, Math.abs(b) * 0.00005);
  if (close(v, want) || (e.either_sign && close(-v, want))) return true;
  // 168.3% may come rounded (168 or 168.3) or as a fraction (1.683).
  return Boolean(e.percent) && (Math.abs(v - want) <= 0.51 || Math.abs(v * 100 - want) <= 0.51);
}

const nice = (n: number) => n.toLocaleString("en-IN", { maximumFractionDigits: 2 });
const first = (label: string) => label.split("|")[0];

/** The right answer in a few words, for the results list. */
export function expectText(e: Expect): string {
  const unit = e.percent ? "%" : "";
  if (e.value !== undefined) return nice(e.value) + unit;
  if (e.count !== undefined) return nice(e.count);
  if (e.top !== undefined) return first(e.top);
  if (e.list) return e.list.map(first).join(", ");
  return Object.entries(e.groups ?? {}).map(([k, v]) => `${first(k)}: ${nice(v)}${unit}`).join(", ");
}

/** null when the answer is right, otherwise what is wrong with it. */
export function findMistake(e: Expect, result: QueryResult | null, text = ""): string | null {
  if (!result) return textMistake(e, text);
  const rows = result.rows.map((r) => result.columns.map((c) => r[c.name] ?? null));
  const has = (row: Cell[], label: string) => {
    const ok = spellings(label);
    return row.some((c) => ok.includes(plain(c)));
  };
  if (!rows.length) return "The answer has no rows.";

  if (e.value !== undefined || e.count !== undefined) {
    const want = (e.value ?? e.count)!;
    if (e.count !== undefined && rows.length === want && rows.length > 1) return null;
    // A short comparison (2025, 2026, difference) is fine too, as long as the number is there.
    if (rows.length <= 4 && rows.some((r) => r.some((c) => near(number(c), want, e)))) return null;
    return rows.length === 1 ? `It says ${rows[0].map((c) => (typeof c === "number" ? nice(c) : plain(c))).join(", ")}.` : `It lists ${rows.length} rows instead of one number. The first one says ${rows[0].map((c) => (typeof c === "number" ? nice(c) : plain(c))).join(", ")}.`;
  }
  if (e.top !== undefined) return has(rows[0], e.top) ? null : `It says ${rows[0].map((c) => c ?? "(blank)").join(", ")}.`;
  if (e.list) {
    const lost = e.list.filter((l) => !rows.some((r) => has(r, l)));
    if (lost.length) return `Missing: ${lost.map(first).join(", ")}.`;
    return rows.length === e.list.length ? null : `It lists ${rows.length} rows, the right number is ${e.list.length}.`;
  }
  const groups = Object.entries(e.groups ?? {});
  for (const [label, want] of groups) {
    const row = rows.find((r) => has(r, label));
    if (!row) return `${first(label)} is missing.`;
    if (!row.some((c) => near(number(c), want, e))) return `${first(label)} should be ${nice(want)}${e.percent ? "%" : ""}, it says ${row.map((c) => (typeof c === "number" ? nice(c) : c ?? "(blank)")).join(", ")}.`;
  }
  // One extra row is fine: blanks, or codes that are missing from the other sheet.
  return rows.length <= groups.length + 1 ? null : `It lists ${rows.length} groups, the right number is ${groups.length}.`;
}

/** Some questions ("how many products do we have?") are answered in words, without a query. */
function textMistake(e: Expect, text: string): string | null {
  const said = plain(text);
  const numbers = (said.match(/-?\d[\d,]*(?:\.\d+)?/g) ?? []).map((n) => Number(n.replace(/,/g, "")));
  const num = (want: number) => numbers.some((n) => near(n, want, e));
  const word = (label: string) => spellings(label).some((s) => s.length > 2 && said.includes(s));
  const ok =
    e.value !== undefined ? num(e.value)
    : e.count !== undefined ? num(e.count)
    : e.top !== undefined ? word(e.top)
    : e.list ? e.list.every(word)
    : Object.entries(e.groups ?? {}).every(([k, v]) => word(k) && num(v));
  return ok ? null : said ? "It answered in words, without the right number." : "There was no answer.";
}
