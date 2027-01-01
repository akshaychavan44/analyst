import { cleanGrid, unifySpellings } from "./clean";
import {
  checkQuality,
  indianPhone,
  isEmailColumn,
  isIdColumn,
  isNum,
  isPhoneColumn,
  isValidEmail,
  isValidPhone,
  ISO_DATE_RE,
  LOOSE_DATE_RE,
  validIsoDate,
  type IssueKind,
  type IssueRow,
  type QualityIssue,
  type QualityReport,
} from "./quality";
import type { Cell, CleaningReport } from "./types";

/**
 * Automatic cleaning of every uploaded file and Google Sheet: tidies the grid (clean.ts), then fixes the
 * problems the data check finds. Used in the browser on upload and on the server when a saved report
 * re-reads a Google Sheet, so both always give the same numbers.
 *
 * It only does what can't change a real figure:
 *  - a repeated row goes when it is the same entry (same ID, same details), never just because an ID repeats;
 *  - a value that can't be right (31/02/2026, a 5-digit mobile) is corrected when there is one possible
 *    answer, otherwise cleared;
 *  - blanks are never filled with guesses, and unusual amounts are never changed.
 * Every change keeps the old value and its row number (report.fixed).
 */
export interface CleanTable {
  columns: string[];
  rows: Cell[][];
  report: CleaningReport;
  quality: QualityReport;
}

const MAX_ROWS = 300;
const SERIAL_RE = /^(sr|sl|s|serial|row)(_?no|_?num|_?number)?$/;
const CONTACT_RE = /(^|_)(address|remarks?|notes?|comments?)(_|$)/;
/** Columns that are clearly amounts or counts, where a word can't be a real value. */
const MEASURE_RE =
  /(^|_)(amount|amt|price|rate|cost|qty|quantity|sales?|revenue|profit|total|value|salary|wages?|tax|gst|discount|budget|target|balance|paid|due|days|hours|units|stock|marks|score|age|weight|count|expenses?|income|payment)(_|$)/;
const WORDS: Record<string, number> = Object.fromEntries(
  "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty"
    .split(" ")
    .map((w, i) => [w, i]),
);

const filledCell = (v: Cell | undefined) => v !== null && v !== undefined && v !== "";
/** Only a few odd values in a column are mistakes. When many look odd, the column is probably something else. */
const isFew = (bad: number, filled: number) => bad * 2 < filled && bad <= Math.max(1, filled * 0.2);

/** "ten" → 10, "12 pcs" → 12, "5%" → 5 (or 0.05 when the rest of the column is written as 0.05). */
function readNumber(v: string, asFraction: boolean): number | null {
  const t = v.toLowerCase().trim();
  if (t in WORDS) return WORDS[t];
  const m = t.match(/^(-?\d[\d,]*(?:\.\d+)?)\s*(kgs?|pcs?|pieces?|nos?|units?|days?|hrs?|hours?|%)\.?$/);
  if (!m) return null;
  const n = Number(m[1].replace(/,/g, ""));
  return m[2] === "%" && asFraction ? n / 100 : n;
}

/** A date that has only one possible reading: 12/25/2026 in a DD/MM column, or Excel's own day number. */
function readDate(v: Cell): string | null {
  if (isNum(v)) {
    const n = Number(v);
    return n > 20_000 && n < 80_000 ? new Date(Date.UTC(1899, 11, 30) + Math.floor(n) * 86_400_000).toISOString().slice(0, 10) : null;
  }
  const m = String(v).match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  if (!m) return null;
  const iso = `${m[3]}-${m[1].padStart(2, "0")}-${m[2].padStart(2, "0")}`;
  return validIsoDate(iso) ? iso : null;
}

/** "Name@Example,com " → "Name@Example.com", or null when it still isn't an address. */
function readEmail(v: string): string | null {
  const t = v.replace(/^mailto:/i, "").replace(/\s+/g, "").replace(/,(?=[a-z]{2,}$)/i, ".").replace(/[.,;]+$/, "");
  return isValidEmail(t) ? t : null;
}

export function cleanTable(grid: Cell[][]): CleanTable {
  const tidy = cleanGrid(grid);
  const { columns, report } = tidy;
  let rows = tidy.rows;
  let source = tidy.sourceRows;
  let before = rows.map((r) => r.slice());
  const record = (r: Cell[]) => Object.fromEntries(columns.map((c, i) => [c, r[i] ?? null]));

  const log = new Map<string, { kind: IssueKind; column: string | null; changed: number; cleared: number; rows: IssueRow[] }>();
  function note(kind: IssueKind, column: string | null, row: Omit<IssueRow, "record">, original: Cell[], cleared = false) {
    const key = `${kind}|${column ?? ""}`;
    const entry = log.get(key) ?? { kind, column, changed: 0, cleared: 0, rows: [] };
    if (cleared) entry.cleared++;
    else entry.changed++;
    if (entry.rows.length < MAX_ROWS) entry.rows.push({ ...row, record: record(original) });
    log.set(key, entry);
  }
  function change(kind: IssueKind, ri: number, ci: number, to: Cell) {
    const from = rows[ri][ci];
    rows[ri][ci] = to;
    note(kind, columns[ci], { row: source[ri], value: String(from), now: to === null ? "(cleared)" : String(to) }, before[ri], to === null);
  }
  function removeRows(gone: Set<number>) {
    if (!gone.size) return;
    const keep = (_: unknown, i: number) => !gone.has(i);
    rows = rows.filter(keep);
    source = source.filter(keep);
    before = before.filter(keep);
    report.duplicateRowsRemoved += gone.size;
  }
  const filledIn = (ci: number) => rows.map((r, ri) => ({ ri, v: r[ci] })).filter((x) => filledCell(x.v));

  for (const d of tidy.duplicates) {
    note("duplicate_rows", null, { row: d.row, value: "Whole row", now: "(row removed)", note: `Same as row ${d.sameAs}` }, d.values);
  }

  // One spelling per name.
  const unified = unifySpellings(columns, rows, (ri, ci, from, to) =>
    note("category_mismatch", columns[ci], { row: source[ri], value: from, now: to }, before[ri]),
  );
  report.spellingsUnified = unified.changed;
  report.spellingExamples = unified.examples;

  // Values that can be corrected.
  columns.forEach((col, ci) => {
    const filled = filledIn(ci);
    if (!filled.length) return;
    if (isPhoneColumn(col)) {
      if (!isFew(filled.filter((x) => !isValidPhone(x.v)).length, filled.length)) return;
      for (const { ri, v } of filled) {
        const ten = typeof v === "string" ? indianPhone(v) : null;
        if (ten && ten !== v && !/[,;/]/.test(v as string)) change("phone_format", ri, ci, ten);
      }
    } else if (isEmailColumn(col)) {
      for (const { ri, v } of filled) {
        const fixed = isValidEmail(v) ? null : readEmail(String(v));
        if (fixed) change("invalid_email", ri, ci, fixed);
      }
    } else if (isDateColumn(filled.map((x) => x.v))) {
      for (const { ri, v } of filled) {
        const fixed = typeof v === "string" && validIsoDate(v) ? null : readDate(v);
        if (fixed) change("invalid_date", ri, ci, fixed);
      }
    } else if (!isIdColumn(col) && filled.filter((x) => isNum(x.v)).length / filled.length >= 0.8) {
      const asFraction = filled.every((x) => !isNum(x.v) || Math.abs(Number(x.v)) <= 1);
      for (const { ri, v } of filled) {
        const n = isNum(v) ? null : readNumber(String(v), asFraction);
        if (n !== null) change("invalid_number", ri, ci, n);
      }
    }
  });

  // Copies that only show up now that spellings and formats are the same.
  const seen = new Map<string, number>();
  const copies = new Set<number>();
  rows.forEach((r, ri) => {
    const key = JSON.stringify(r);
    const first = seen.get(key);
    if (first === undefined) return void seen.set(key, ri);
    copies.add(ri);
    note("duplicate_rows", null, { row: source[ri], value: "Whole row", now: "(row removed)", note: `Same as row ${source[first]}` }, before[ri]);
  });
  removeRows(copies);

  // The same entry typed twice: same ID and the same details.
  const idCol = columns.findIndex((col, ci) => {
    if (!isIdColumn(col) || SERIAL_RE.test(col) || isPhoneColumn(col)) return false;
    const filled = filledIn(ci);
    return filled.length >= 5 && new Set(filled.map((x) => String(x.v).toLowerCase())).size / filled.length >= 0.8;
  });
  if (idCol >= 0) {
    const firstWith = new Map<string, number>();
    const merged = new Set<number>();
    rows.forEach((r, ri) => {
      if (!filledCell(r[idCol])) return;
      const key = String(r[idCol]).toLowerCase();
      const first = firstWith.get(key);
      if (first === undefined) return void firstWith.set(key, ri);
      const lost = mergeInto(columns, rows[first], r, idCol);
      if (!lost) return;
      merged.add(ri);
      note(
        "duplicate_ids",
        columns[idCol],
        {
          row: source[ri],
          value: String(r[idCol]),
          now: "(row removed)",
          note: `Same entry as row ${source[first]}${lost.length ? `. This row had ${lost.join(", ")}` : ""}`,
        },
        before[ri],
      );
    });
    removeRows(merged);
  }

  // Values that can't be right and have no single correct reading: cleared, so totals and dates work.
  columns.forEach((col, ci) => {
    const filled = filledIn(ci);
    let kind: IssueKind;
    let bad: typeof filled;
    if (isPhoneColumn(col)) [kind, bad] = ["invalid_phone", filled.filter((x) => !isValidPhone(x.v))];
    else if (isEmailColumn(col)) [kind, bad] = ["invalid_email", filled.filter((x) => !isValidEmail(x.v))];
    else if (isDateColumn(filled.map((x) => x.v))) [kind, bad] = ["invalid_date", filled.filter((x) => !(typeof x.v === "string" && validIsoDate(x.v)))];
    else if (MEASURE_RE.test(col) && !isIdColumn(col)) [kind, bad] = ["invalid_number", filled.filter((x) => !isNum(x.v))];
    else return;
    if (bad.length && isFew(bad.length, filled.length)) for (const { ri } of bad) change(kind, ri, ci, null);
  });

  report.rowsOut = rows.length;
  const quality = checkQuality(columns, rows, { sourceRows: source });
  quality.fixed = [...log.values()].map(describe);
  return { columns, rows, report, quality };
}

function isDateColumn(values: Cell[]): boolean {
  if (!values.length) return false;
  const iso = values.filter((v) => typeof v === "string" && ISO_DATE_RE.test(v)).length;
  const loose = values.filter((v) => typeof v === "string" && LOOSE_DATE_RE.test(v)).length;
  return iso / values.length >= 0.6 || (iso > 0 && (iso + loose) / values.length >= 0.8);
}

/**
 * When `extra` is the same entry as `main` (every detail equal or blank; only contact details and remarks
 * may differ), fills main's blanks from it and returns the details that are dropped. Otherwise null:
 * two different sales that share an ID by mistake must both stay.
 */
function mergeInto(columns: string[], main: Cell[], extra: Cell[], idCol: number): string[] | null {
  const lost: string[] = [];
  const take: [number, Cell][] = [];
  let same = 0;
  for (let c = 0; c < columns.length; c++) {
    const col = columns[c];
    if (c === idCol || SERIAL_RE.test(col)) continue;
    const [a, b] = [main[c], extra[c]];
    if (!filledCell(b)) continue;
    if (!filledCell(a)) take.push([c, b]);
    else if (String(a).toLowerCase() === String(b).toLowerCase()) same++;
    else if (isPhoneColumn(col) || isEmailColumn(col) || CONTACT_RE.test(col)) {
      const better = (isPhoneColumn(col) && !isValidPhone(a) && isValidPhone(b)) || (isEmailColumn(col) && !isValidEmail(a) && isValidEmail(b));
      if (better) take.push([c, b]);
      lost.push(`${col} ${better ? a : b}`);
    } else return null;
  }
  if (same < 2) return null;
  for (const [c, v] of take) main[c] = v;
  return lost;
}

function describe(f: { kind: IssueKind; column: string | null; changed: number; cleared: number; rows: IssueRow[] }): QualityIssue {
  const count = f.changed + f.cleared;
  const s = count === 1 ? "" : "s";
  const inCol = f.column ? ` in “${f.column}”` : "";
  const how = [f.changed && `${f.changed} corrected`, f.cleared && `${f.cleared} cleared`].filter(Boolean).join(", ");
  const clearedAdvice = f.cleared
    ? "Cleared values could not be right. The old value is listed here, so you can type the right one in your file."
    : "There was only one possible right value.";
  const text: Partial<Record<IssueKind, [string, string]>> = {
    duplicate_rows: [`${count} duplicate row${s} removed`, "Each was an exact copy of another row. One copy is kept."],
    duplicate_ids: [`${count} double entr${count === 1 ? "y" : "ies"} removed${inCol}`, "Same ID and same details as another row, so it was the same entry typed twice."],
    category_mismatch: [`${count} spelling${s} made the same${inCol}`, `For example: ${f.rows[0]?.value} → ${f.rows[0]?.now}.`],
    phone_format: [`${count} phone number${s} put in the same 10-digit format${inCol}`, "Only the writing changed, not the number."],
    invalid_phone: [`${count} wrong phone number${s}${inCol}: ${how}`, clearedAdvice],
    invalid_email: [`${count} wrong email${s}${inCol}: ${how}`, clearedAdvice],
    invalid_date: [`${count} wrong date${s}${inCol}: ${how}`, clearedAdvice],
    invalid_number: [`${count} value${s} that ${count === 1 ? "isn't a number" : "aren't numbers"}${inCol}: ${how}`, clearedAdvice],
  };
  const [title, advice] = text[f.kind] ?? [f.kind, ""];
  return { kind: f.kind, severity: "medium", column: f.column, title, advice, count, rows: f.rows };
}
