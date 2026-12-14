import type { Cell, CleaningReport } from "./types";

const BLANK_TOKENS = new Set(["", "na", "n/a", "null", "none", "nil", "-", "--", "#n/a"]);
// After removing currency signs, spaces and brackets: 1,23,456.50 or 1234.5
const NUMBER_RE = /^-?(\d{1,3}(,\d{2,3})+|\d+)(\.\d+)?$/;
const DATE_RE = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/;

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
        const core = t.replace(/[₹$€£\s]/g, "").replace(/^\((.*)\)$/, "$1");
        if (/[,₹$€£()]/.test(t) && NUMBER_RE.test(core)) {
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

  // Drop empty columns (no header and no values).
  const keep: number[] = [];
  for (let c = 0; c < width; c++) {
    const headerBlank = isBlank(header[c] ?? null);
    const hasValues = rows.some((r) => !isBlank(r[c]));
    if (!headerBlank || hasValues) keep.push(c);
  }
  report.emptyColumnsRemoved = width - keep.length;
  rows = rows.map((r) => keep.map((c) => r[c]));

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
    for (const r of rows) {
      const v = r[ci];
      if (typeof v !== "string") continue;
      const m = v.match(DATE_RE);
      if (!m) continue;
      const day = Number(monthFirst ? m[2] : m[1]);
      const month = Number(monthFirst ? m[1] : m[2]);
      if (month < 1 || month > 12 || day < 1 || day > 31) continue;
      r[ci] = `${m[3]}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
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
