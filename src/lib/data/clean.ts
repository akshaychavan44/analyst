import type { Cell, CleaningReport } from "./types";

const BLANK_TOKENS = new Set(["", "na", "n/a", "null", "none", "nil", "-", "--", "#n/a"]);
// After removing currency signs, spaces and brackets: 1,23,456.50 or 1234.5
const NUMBER_RE = /^-?(\d{1,3}(,\d{2,3})+|\d+)(\.\d+)?$/;
const DATE_RE = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})$/;
// 24-Dec-26, 24 Dec 2026, 24-December-2026, 24/Dec/2026
const DAY_MON_RE = /^(\d{1,2})[\s/.-]+([a-z]{3,9})\.?[\s/.,-]+(\d{4}|\d{2})$/i;
// Dec 24, 2026 / December 24 2026
const MON_DAY_RE = /^([a-z]{3,9})\.?[\s/.-]+(\d{1,2})(?:st|nd|rd|th)?,?[\s/.-]+(\d{4}|\d{2})$/i;
// 2026-1-5 or 2026/01/05 (year first, not zero-padded)
const YMD_RE = /^(\d{4})[/.-](\d{1,2})[/.-](\d{1,2})$/;
const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12,
};
// "Total", "Grand Total", "Sub-total", "Totals:" — summary rows at the end of MIS sheets, not data.
const TOTAL_RE = /^(grand\s*|sub[\s-]*)?totals?\s*:?$/i;

function monthNumber(name: string): number | null {
  const n = name.toLowerCase();
  if (MONTHS[n]) return MONTHS[n];
  const short = n.slice(0, 3);
  // Full names only (March, Sept…), so words like "Mayor" are not read as a month.
  const full = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
  const i = full.indexOf(n);
  if (i >= 0) return i + 1;
  return n.length === 3 && MONTHS[short] ? MONTHS[short] : null;
}

const fullYear = (y: string) => (y.length === 2 ? 2000 + Number(y) : Number(y));
const isoDate = (y: number, m: number, d: number) =>
  `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;

/** Dates written with a month name or year first (24-Dec-26, Dec 24 2026, 2026-1-5) as YYYY-MM-DD, or null. */
function namedOrYearFirstDate(v: string): string | null {
  let m = v.match(DAY_MON_RE);
  if (m) {
    const month = monthNumber(m[2]);
    const day = Number(m[1]);
    return month && day >= 1 && day <= 31 ? isoDate(fullYear(m[3]), month, day) : null;
  }
  m = v.match(MON_DAY_RE);
  if (m) {
    const month = monthNumber(m[1]);
    const day = Number(m[2]);
    return month && day >= 1 && day <= 31 ? isoDate(fullYear(m[3]), month, day) : null;
  }
  m = v.match(YMD_RE);
  if (m) {
    const month = Number(m[2]);
    const day = Number(m[3]);
    return month >= 1 && month <= 12 && day >= 1 && day <= 31 ? isoDate(Number(m[1]), month, day) : null;
  }
  return null;
}

/** Turns any header text into a safe, readable SQL column name. */
export function toIdentifier(raw: string, fallback: string): string {
  let id = raw
    .trim()
    .toLowerCase()
    .replace(/[%]/g, " pct ")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  if (!id) id = fallback;
  if (/^[0-9]/.test(id)) id = `c_${id}`;
  return id;
}

export function uniqueName(base: string, taken: Set<string>): string {
  let name = base;
  let n = 2;
  while (taken.has(name)) name = `${base}_${n++}`;
  taken.add(name);
  return name;
}

function isBlank(v: Cell): boolean {
  return v === null || (typeof v === "string" && BLANK_TOKENS.has(v.trim().toLowerCase()));
}

/**
 * Cleans a raw grid (first non-empty row = headers):
 * trims text, standardizes blanks, fixes numbers like "₹1,200",
 * turns DD/MM/YYYY dates into YYYY-MM-DD, drops empty rows/columns
 * and exact duplicate rows.
 */
export function cleanGrid(grid: Cell[][]): {
  columns: string[];
  rows: Cell[][];
  report: CleaningReport;
  /** Spreadsheet row number (as the user sees it in Excel) of each kept row. */
  sourceRows: number[];
  /** Exact duplicate rows that were removed, with the row they repeat. */
  duplicates: { row: number; sameAs: number; values: Cell[] }[];
} {
  const report: CleaningReport = {
    rowsIn: 0,
    rowsOut: 0,
    emptyRowsRemoved: 0,
    emptyColumnsRemoved: 0,
    duplicateRowsRemoved: 0,
    renamedColumns: [],
    numbersFixed: 0,
    datesFixed: 0,
    blanksStandardized: 0,
    totalRowsRemoved: 0,
  };

  const rowIsEmpty = (r: Cell[]) => r.every(isBlank);
  // Header = first row that fills at least half the columns, so title lines above the table are skipped.
  const filledCount = (r: Cell[]) => r.filter((v) => !isBlank(v)).length;
  const widest = Math.max(0, ...grid.map(filledCount));
  let headerIndex = grid.findIndex((r) => filledCount(r) >= Math.max(2, Math.ceil(widest * 0.5)));
  if (headerIndex === -1) headerIndex = grid.findIndex((r) => !rowIsEmpty(r));
  if (headerIndex === -1) return { columns: [], rows: [], report, sourceRows: [], duplicates: [] };

  const width = Math.max(...grid.map((r) => r.length));
  const header = grid[headerIndex];
  const body = grid.slice(headerIndex + 1).map((r) => {
    const row = r.slice(0, width);
    while (row.length < width) row.push(null);
    return row;
  });
  report.rowsIn = body.length;

  // Standardize cells.
  const cleaned: Cell[][] = body.map((r) =>
    r.map((v) => {
      if (typeof v === "string") {
        const t = v.trim().replace(/\s+/g, " ");
        if (BLANK_TOKENS.has(t.toLowerCase())) {
          if (t !== "") report.blanksStandardized++;
          return null;
        }
        const core = t
          .replace(/^(rs\.?|inr)\s*(?=[\d(-])/i, "")
          .replace(/\/-$/, "")
          .replace(/[₹$€£\s]/g, "")
          .replace(/^\((.*)\)$/, "$1");
        if (/[,₹$€£()]|^(rs|inr)|\/-$/i.test(t) && NUMBER_RE.test(core)) {
          const negative = t.startsWith("(") && t.endsWith(")");
          const num = Number(core.replace(/,/g, ""));
          if (!Number.isNaN(num)) {
            report.numbersFixed++;
            return negative ? -Math.abs(num) : num;
          }
        }
        return t;
      }
      return v;
    }),
  );

  // Drop empty rows (remembering where each kept row was in the file).
  const firstDataRow = headerIndex + 2;
  let sourceRows = cleaned.map((_, i) => firstDataRow + i).filter((_, i) => !rowIsEmpty(cleaned[i]));
  let rows = cleaned.filter((r) => !rowIsEmpty(r));
  report.emptyRowsRemoved = cleaned.length - rows.length;

  // Drop "Total" / "Grand Total" summary rows: they are sums of the data, so keeping them doubles every total.
  const isTotalRow = (r: Cell[]) => {
    const first = r.find((v) => !isBlank(v));
    return typeof first === "string" && TOTAL_RE.test(first.trim());
  };
  const beforeTotals = rows.length;
  sourceRows = sourceRows.filter((_, i) => !isTotalRow(rows[i]));
  rows = rows.filter((r) => !isTotalRow(r));
  report.totalRowsRemoved = beforeTotals - rows.length;

  // Drop empty columns (no header and no values).
  const keep: number[] = [];
  for (let c = 0; c < width; c++) {
    const headerBlank = isBlank(header[c] ?? null);
    const hasValues = rows.some((r) => !isBlank(r[c]));
    if (!headerBlank || hasValues) keep.push(c);
  }
  report.emptyColumnsRemoved = width - keep.length;
  rows = rows.map((r) => keep.map((c) => r[c]));

  // Dates written with month names (24-Dec-26) or year first: convert when most of the column is dates.
  keep.forEach((_, ci) => {
    const texts = rows.map((r) => r[ci]).filter((v): v is string => typeof v === "string");
    if (texts.length === 0) return;
    const named = texts.filter((v) => namedOrYearFirstDate(v) !== null).length;
    const numeric = texts.filter((v) => DATE_RE.test(v)).length;
    if (named === 0 || (named + numeric) / texts.length < 0.5) return;
    for (const r of rows) {
      const v = r[ci];
      if (typeof v !== "string") continue;
      const iso = namedOrYearFirstDate(v);
      if (iso && iso !== v) {
        r[ci] = iso;
        report.datesFixed++;
      }
    }
  });

  // Dates: per column, decide DD/MM vs MM/DD (default DD/MM, as in India/UK).
  keep.forEach((_, ci) => {
    const matches = rows
      .map((r) => r[ci])
      .filter((v): v is string => typeof v === "string" && DATE_RE.test(v));
    if (matches.length === 0) return;
    // Month first (MM/DD) only if more dates prove it than prove DD/MM, so one typo can't flip a column.
    const parts = matches.map((v) => v.match(DATE_RE)!);
    const proveMonthFirst = parts.filter((m) => Number(m[2]) > 12 && Number(m[1]) <= 12).length;
    const proveDayFirst = parts.filter((m) => Number(m[1]) > 12 && Number(m[2]) <= 12).length;
    const monthFirst = proveMonthFirst > proveDayFirst;
    // Two-digit years (05/12/26) only when the column is mostly dates, so codes like 12-05-26 stay as typed.
    const strings = rows.filter((r) => typeof r[ci] === "string");
    const isoAlready = strings.filter((r) => /^\d{4}-\d{2}-\d{2}$/.test(r[ci] as string)).length;
    const shortYearOk = (matches.length + isoAlready) / Math.max(1, strings.length) >= 0.5;
    for (const r of rows) {
      const v = r[ci];
      if (typeof v !== "string") continue;
      const m = v.match(DATE_RE);
      if (!m || (m[3].length === 2 && !shortYearOk)) continue;
      const day = Number(monthFirst ? m[2] : m[1]);
      const month = Number(monthFirst ? m[1] : m[2]);
      if (month < 1 || month > 12 || day < 1 || day > 31) continue;
      r[ci] = isoDate(fullYear(m[3]), month, day);
      report.datesFixed++;
    }
  });

  // Headers.
  const taken = new Set<string>();
  const columns = keep.map((c, i) => {
    const raw = header[c] == null ? "" : String(header[c]);
    const name = uniqueName(toIdentifier(raw, `column_${i + 1}`), taken);
    if (raw.trim() !== name) report.renamedColumns.push({ from: raw.trim() || "(blank)", to: name });
    return name;
  });

  // Exact duplicates.
  const seen = new Map<string, number>();
  const unique: Cell[][] = [];
  const uniqueSource: number[] = [];
  const duplicates: { row: number; sameAs: number; values: Cell[] }[] = [];
  rows.forEach((r, i) => {
    const key = JSON.stringify(r);
    const first = seen.get(key);
    if (first !== undefined) {
      duplicates.push({ row: sourceRows[i], sameAs: first, values: r });
      return;
    }
    seen.set(key, sourceRows[i]);
    unique.push(r);
    uniqueSource.push(sourceRows[i]);
  });
  sourceRows = uniqueSource;
  report.duplicateRowsRemoved = rows.length - unique.length;
  report.rowsOut = unique.length;

  return { columns, rows: unique, report, sourceRows, duplicates };
}

/**
 * What two spellings of the same name have in common: capitals, spaces, dashes and dots are ignored
 * between letters ("Bank-Transfer", "bank transfer"), but "A+" and "A-" or "1-2" and "12" stay different.
 */
export function spellingKey(v: string): string {
  return v
    .toLowerCase()
    .trim()
    .replace(/\.(?=\s|$)/g, "")
    .replace(/(?<=[\p{L}\p{M}])[\s_.-]+(?=\p{L})/gu, "")
    .replace(/[\s_]+/g, " ");
}

/**
 * In category-like text columns (region, status, branch…), makes values that differ only in
 * capital letters, spaces or dashes the same, using the spelling most rows have ("west", "WEST" → "West").
 * Without this, reports count them as separate groups. Changes rows in place; returns how many cells changed.
 */
export function unifySpellings(
  columns: string[],
  rows: Cell[][],
  onChange?: (row: number, column: number, from: string, to: string) => void,
): { changed: number; examples: string[] } {
  let changed = 0;
  const examples: string[] = [];
  columns.forEach((col, ci) => {
    if (/(^|_)(e_?mail|mail_id)(_|$)/.test(col)) return;
    const texts: string[] = [];
    let filled = 0;
    for (const r of rows) {
      const v = r[ci];
      if (v === null || v === undefined || v === "") continue;
      filled++;
      if (typeof v === "string" && !NUMBER_RE.test(v) && !/^\d{4}-\d{2}-\d{2}/.test(v)) texts.push(v);
    }
    if (texts.length < 5 || texts.length / filled < 0.8) return;
    const forms = new Map<string, Map<string, number>>();
    for (const t of texts) {
      const key = spellingKey(t);
      const f = forms.get(key) ?? new Map<string, number>();
      f.set(t, (f.get(t) ?? 0) + 1);
      forms.set(key, f);
    }
    // Only when values repeat a lot (a category), never for names or IDs that are mostly unique.
    if (forms.size > 60 || forms.size > texts.length * 0.5) return;
    const pick = new Map<string, string>();
    for (const [key, f] of forms) {
      if (f.size < 2) continue;
      // Prefer the neat spelling ("West", not "west" or "WEST") unless another one is far more common.
      const nice = (t: string) => (t !== t.toLowerCase() && t !== t.toUpperCase() ? 1 : t === t.toUpperCase() ? 0.5 : 0);
      const ranked = [...f.entries()].sort((a, b) => b[1] - a[1] || nice(b[0]) - nice(a[0]));
      const neat = ranked.find(([t, n]) => nice(t) === 1 && n * 2 >= ranked[0][1]);
      const main = (neat ?? ranked[0])[0];
      pick.set(key, main);
      if (examples.length < 3) {
        const other = [...f.keys()].find((k) => k !== main);
        if (other) examples.push(`${other.trim()} → ${main}`);
      }
    }
    if (pick.size === 0) return;
    rows.forEach((r, ri) => {
      const v = r[ci];
      if (typeof v !== "string") return;
      const main = pick.get(spellingKey(v));
      if (main !== undefined && main !== v) {
        r[ci] = main;
        changed++;
        onChange?.(ri, ci, v, main);
      }
    });
  });
  return { changed, examples };
}
