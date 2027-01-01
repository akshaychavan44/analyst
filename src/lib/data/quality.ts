import { spellingKey } from "./clean";
import type { Cell } from "./types";

/**
 * Data check (discrepancy report): finds what is left in a table after cleaning (autofix.ts),
 * says how many rows each problem touches and which rows they are, so they
 * can be fixed at the source. Pure code, runs in the browser, no AI.
 */

export type IssueKind =
  | "duplicate_rows"
  | "duplicate_ids"
  | "missing"
  | "invalid_number"
  | "invalid_date"
  | "invalid_email"
  | "invalid_phone"
  | "phone_format"
  | "outlier"
  | "category_mismatch";

export type Severity = "high" | "medium" | "low";

export interface IssueRow {
  /** Row number in the original file (as seen in Excel). */
  row: number;
  value: string;
  /** What the value became, for problems fixed automatically. */
  now?: string;
  note?: string;
  record: Record<string, Cell>;
}

export interface QualityIssue {
  kind: IssueKind;
  severity: Severity;
  column: string | null;
  title: string;
  advice: string;
  count: number;
  /** Affected rows (the first 300 of them, 100 for notes). */
  rows: IssueRow[];
}

export interface QualityReport {
  checkedAt: string;
  rowsChecked: number;
  columnsChecked: number;
  /** Rows with at least one problem still in the data (blanks and unusual values are only notes, so not counted). */
  affectedRows: number;
  /** Share of rows with no problems, 0–100. */
  score: number;
  /** What is still in the data: problems to confirm, and notes (see isNote). */
  issues: QualityIssue[];
  /** What was fixed automatically, with the old values. Missing on tables added before automatic fixing. */
  fixed?: QualityIssue[];
  /** False when row numbers are positions in the data, not the original file. */
  fileRowNumbers: boolean;
}

export const KIND_LABEL: Record<IssueKind, string> = {
  duplicate_rows: "Duplicate rows",
  duplicate_ids: "Repeated ID / key",
  missing: "Missing values",
  invalid_number: "Not a number",
  invalid_date: "Wrong date",
  invalid_email: "Wrong email",
  invalid_phone: "Wrong phone number",
  phone_format: "Phone number format",
  outlier: "Unusual value",
  category_mismatch: "Same name, different spelling",
};

/** Blanks and unusual values may well be right, and only a person can know: worth knowing, not a problem. */
export const isNote = (i: Pick<QualityIssue, "kind">) => i.kind === "missing" || i.kind === "outlier";

/** Problems that need a person's answer. */
export const toConfirm = (r: QualityReport | undefined) => (r?.issues ?? []).filter((i) => !isNote(i));

/** Everything wrong in the file itself, also what AskSheet fixed in its own copy: for the team to correct at the source. */
export function sourceIssues(r: QualityReport): QualityIssue[] {
  const fixed = (r.fixed ?? [])
    .filter((f) => f.kind !== "phone_format" && !r.issues.some((i) => i.kind === f.kind && i.column === f.column))
    .map((f) => ({
      ...f,
      title: `${KIND_LABEL[f.kind]}${f.column ? ` in “${f.column}”` : ""}`,
      advice: "AskSheet corrected its own copy. Please correct these rows in your file too.",
    }));
  return [...r.issues, ...fixed];
}

const MAX_ROWS = 300;
const MAX_NOTE_ROWS = 100; // keeps the details saved with each table small
const NUM_RE = /^-?\d+(\.\d+)?$/;
export const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})(?:[ T]\d{2}:\d{2}(?::\d{2})?)?$/;
export const LOOSE_DATE_RE = /^\d{1,4}[/.-]\d{1,2}[/.-]\d{1,4}$/;
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i;

export const isIdColumn = (c: string) =>
  /(^|_)(id|code|no|num|number|invoice|order_no|emp_id|employee_id|customer_id|pan|gstin|aadhaar|account)$/.test(c) ||
  /^(id|sr_no|s_no|serial_no)$/.test(c);
export const isEmailColumn = (c: string) => /(^|_)(e_?mail|mail_id)(_|$)/.test(c);
export const isPhoneColumn = (c: string) => /(^|_)(phone|mobile|mob|contact_no|contact_number|whatsapp|cell)(_|$)/.test(c);
const isSerialColumn = (c: string) => /^(sr_no|s_no|serial_no|sl_no|row_no|no|id)$/.test(c);

function show(v: Cell): string {
  if (v === null) return "(blank)";
  return String(v);
}

export function validIsoDate(v: string): boolean {
  const m = v.match(ISO_DATE_RE);
  if (!m) return false;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1 || y < 1900 || y > 2100) return false;
  const days = new Date(Date.UTC(y, mo, 0)).getUTCDate();
  return d <= days;
}

export const isValidEmail = (v: Cell) =>
  String(v).split(/[,;/]/).every((p) => EMAIL_RE.test(p.trim()));

/** A phone number's digits as a 10-digit Indian number, or null when it isn't one. */
export function indianPhone(v: string): string | null {
  const d = v.replace(/\.0+$/, "").replace(/\D/g, "");
  if (d.length === 10) return d;
  if (d.length === 12 && d.startsWith("91")) return d.slice(2);
  if (d.length === 11 && d.startsWith("0")) return d.slice(1);
  return null;
}
/** One number, or several like "98… / 99…". Numbers from other countries count when written with a +. */
export const isValidPhone = (v: Cell) =>
  String(v)
    .split(/[,;/]/)
    .every((p) => indianPhone(p) !== null || (/^\s*\+(?!91)/.test(p) && /^\d{8,15}$/.test(p.replace(/\D/g, ""))));

export const isNum = (v: Cell) => typeof v === "number" || (typeof v === "string" && NUM_RE.test(v));

function quantile(sorted: number[], q: number): number {
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

export function checkQuality(
  columns: string[],
  rows: Cell[][],
  opts: {
    sourceRows?: number[];
    duplicates?: { row: number; sameAs: number; values: Cell[] }[];
  } = {},
): QualityReport {
  const fileRowNumbers = Boolean(opts.sourceRows);
  const rowNo = (i: number) => opts.sourceRows?.[i] ?? i + 2;
  const record = (r: Cell[]) => Object.fromEntries(columns.map((c, ci) => [c, r[ci] ?? null]));
  const issues: QualityIssue[] = [];
  const affected = new Set<number>();
  const n = rows.length;

  function add(issue: Omit<QualityIssue, "rows" | "count">, hits: { i: number; value: Cell; note?: string }[]) {
    if (!hits.length) return;
    if (!isNote(issue)) hits.forEach((h) => affected.add(h.i));
    issues.push({
      ...issue,
      count: hits.length,
      rows: hits.slice(0, isNote(issue) ? MAX_NOTE_ROWS : MAX_ROWS).map((h) => ({ row: rowNo(h.i), value: show(h.value), note: h.note, record: record(rows[h.i]) })),
    });
  }

  // 1. Exact duplicate rows (already removed by auto-clean, listed so they can be fixed at the source).
  const dups = opts.duplicates ?? [];
  if (dups.length) {
    issues.push({
      kind: "duplicate_rows",
      severity: "medium",
      column: null,
      title: `${dups.length} row${dups.length > 1 ? "s were" : " was"} an exact copy of another row`,
      advice: "Already removed automatically. Check the source so the same entry isn't typed twice.",
      count: dups.length,
      rows: dups.slice(0, MAX_ROWS).map((d) => ({
        row: d.row,
        value: "Whole row",
        note: `Same as row ${d.sameAs}`,
        record: record(d.values),
      })),
    });
  }

  columns.forEach((col, ci) => {
    const values = rows.map((r) => r[ci] ?? null);
    const filled = values.map((v, i) => ({ v, i })).filter((x) => x.v !== null && x.v !== "");
    if (filled.length === 0) {
      issues.push({
        kind: "missing",
        severity: "medium",
        column: col,
        title: `“${col}” is completely empty`,
        advice: "Fill it in at the source, or remove the column if it isn't needed.",
        count: n,
        rows: [],
      });
      return;
    }

    // 2. Missing values.
    const blanks = values.map((v, i) => ({ v, i })).filter((x) => x.v === null || x.v === "");
    if (blanks.length) {
      const share = blanks.length / Math.max(1, n);
      add(
        {
          kind: "missing",
          severity: share > 0.2 ? "high" : share > 0.05 ? "medium" : "low",
          column: col,
          title: `${blanks.length.toLocaleString()} blank value${blanks.length > 1 ? "s" : ""} in “${col}” (${Math.round(share * 100) || "<1"}%)`,
          advice: "Ask for the missing details, or confirm the blanks are expected.",
        },
        blanks.map((b) => ({ i: b.i, value: null })),
      );
    }

    // 3. Values in the wrong format: a mostly-number or mostly-date column with odd entries.
    const numShare = filled.filter((x) => isNum(x.v)).length / filled.length;
    const dateLike = filled.filter((x) => typeof x.v === "string" && ISO_DATE_RE.test(x.v));
    const dateShare = dateLike.length / filled.length;
    const looseDates = filled.filter((x) => typeof x.v === "string" && (ISO_DATE_RE.test(x.v) || LOOSE_DATE_RE.test(x.v))).length / filled.length;

    if (numShare >= 0.8 && numShare < 1 && !isPhoneColumn(col) && !isIdColumn(col)) {
      add(
        {
          kind: "invalid_number",
          severity: "high",
          column: col,
          title: `“${col}” should be a number but has text in some rows`,
          advice: "Correct these entries; totals and averages skip them.",
        },
        filled.filter((x) => !isNum(x.v)).map((x) => ({ i: x.i, value: x.v, note: "Not a number" })),
      );
    }

    if (dateShare >= 0.6 || looseDates >= 0.8) {
      const bad = filled.filter((x) => !(typeof x.v === "string" && validIsoDate(x.v)));
      add(
        {
          kind: "invalid_date",
          severity: "high",
          column: col,
          title: `“${col}” has dates that are wrong or impossible`,
          advice: "Fix these dates (for example 31/02 or 45/13 do not exist). Use DD/MM/YYYY.",
        },
        bad.map((x) => ({ i: x.i, value: x.v, note: typeof x.v === "string" && ISO_DATE_RE.test(x.v) ? "Date does not exist" : "Not a valid date" })),
      );
    }

    // 4. Emails and phone numbers.
    if (isEmailColumn(col)) {
      add(
        { kind: "invalid_email", severity: "medium", column: col, title: `“${col}” has email addresses in the wrong format`, advice: "Correct these addresses so reports and messages reach the right person." },
        filled.filter((x) => !isValidEmail(x.v)).map((x) => ({ i: x.i, value: x.v, note: "Not a valid email" })),
      );
    }
    if (isPhoneColumn(col)) {
      add(
        {
          kind: "invalid_phone",
          severity: "medium",
          column: col,
          title: `“${col}” has phone numbers with the wrong number of digits`,
          advice: "Indian mobile numbers have 10 digits (12 with 91 in front).",
        },
        filled
          .filter((x) => !isValidPhone(x.v))
          .map((x) => ({ i: x.i, value: x.v, note: `${String(x.v).replace(/\.0+$/, "").replace(/\D/g, "").length} digits` })),
      );
    }

    // 5. Repeated IDs / keys (should be unique).
    if ((isIdColumn(col) || isEmailColumn(col) || isPhoneColumn(col)) && filled.length >= 5) {
      const groups = new Map<string, number[]>();
      for (const x of filled) {
        const key = String(x.v).trim().toLowerCase();
        groups.set(key, [...(groups.get(key) ?? []), x.i]);
      }
      const uniqueShare = groups.size / filled.length;
      if (uniqueShare >= 0.8) {
        const hits: { i: number; value: Cell; note?: string }[] = [];
        for (const idxs of groups.values()) {
          if (idxs.length < 2) continue;
          for (const i of idxs) hits.push({ i, value: values[i], note: `Appears ${idxs.length} times (rows ${idxs.slice(0, 5).map(rowNo).join(", ")}${idxs.length > 5 ? "…" : ""})` });
        }
        hits.sort((a, b) => String(a.value).localeCompare(String(b.value)) || a.i - b.i);
        add(
          {
            kind: "duplicate_ids",
            severity: "high",
            column: col,
            title: `Same “${col}” used on more than one row`,
            advice: "These rows share it but their other details differ, so all were kept. Check which one is right, or correct the typing mistake.",
          },
          hits,
        );
      }
    }

    // 6. Unusual (outlier) numbers.
    if (numShare >= 0.8 && filled.length >= 10 && !isIdColumn(col) && !isPhoneColumn(col) && !isSerialColumn(col) && dateShare < 0.5) {
      const nums = filled.filter((x) => isNum(x.v)).map((x) => ({ i: x.i, v: Number(x.v) }));
      const sorted = nums.map((x) => x.v).sort((a, b) => a - b);
      const q1 = quantile(sorted, 0.25);
      const q3 = quantile(sorted, 0.75);
      const iqr = q3 - q1;
      if (iqr > 0) {
        const lo = q1 - 3 * iqr;
        const hi = q3 + 3 * iqr;
        const median = quantile(sorted, 0.5);
        const fmt = (x: number) => x.toLocaleString("en-IN", { maximumFractionDigits: 2 });
        add(
          {
            kind: "outlier",
            severity: "low",
            column: col,
            title: `“${col}” has values far bigger or smaller than usual`,
            advice: `Most values are between ${fmt(q1)} and ${fmt(q3)}. Check these are real and not typing mistakes (an extra zero, wrong sign).`,
          },
          nums.filter((x) => x.v < lo || x.v > hi).map((x) => ({ i: x.i, value: x.v, note: `Typical value is about ${fmt(median)}` })),
        );
      }
    }

    // 7. Same category written different ways ("Delhi", "delhi", "DELHI ").
    const texts = filled.filter((x) => typeof x.v === "string" && !isNum(x.v) && !ISO_DATE_RE.test(x.v as string));
    if (texts.length >= 5 && texts.length / filled.length >= 0.8 && !isIdColumn(col) && !isEmailColumn(col)) {
      const spellings = new Map<string, Map<string, number[]>>();
      for (const x of texts) {
        const raw = x.v as string;
        const key = spellingKey(raw);
        if (!key) continue;
        const forms = spellings.get(key) ?? new Map<string, number[]>();
        forms.set(raw, [...(forms.get(raw) ?? []), x.i]);
        spellings.set(key, forms);
      }
      // Only for category-like columns (values repeat a lot).
      if (spellings.size <= 60 && spellings.size <= texts.length * 0.5) {
        const hits: { i: number; value: Cell; note?: string }[] = [];
        for (const forms of spellings.values()) {
          if (forms.size < 2) continue;
          const ranked = [...forms.entries()].sort((a, b) => b[1].length - a[1].length);
          const main = ranked[0][0];
          for (const [form, idxs] of ranked.slice(1)) for (const i of idxs) hits.push({ i, value: form, note: `Most rows say “${main}”` });
        }
        add(
          {
            kind: "category_mismatch",
            severity: "medium",
            column: col,
            title: `“${col}” has the same name written in different ways`,
            advice: "AskSheet already treats them as one in reports, but other files and tools won't. Use one spelling everywhere.",
          },
          hits,
        );
      }
    }
  });

  const order: Record<Severity, number> = { high: 0, medium: 1, low: 2 };
  issues.sort((a, b) => order[a.severity] - order[b.severity] || b.count - a.count);
  return {
    checkedAt: new Date().toISOString(),
    rowsChecked: n,
    columnsChecked: columns.length,
    affectedRows: affected.size,
    score: n ? Math.floor(((n - affected.size) / n) * 100) : 100,
    issues,
    fileRowNumbers,
  };
}
