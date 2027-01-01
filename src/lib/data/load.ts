"use client";

import Papa from "papaparse";
import { cleanTable } from "./autofix";
import { cleanGrid, toIdentifier, uniqueName } from "./clean";
import { execute, getDb, quoteIdent, runQuery } from "./duckdb";
import { checkQuality } from "./quality";
import { tableCsv } from "./session";
import type { Cell, ColumnInfo, TableInfo } from "./types";

type Grid = Cell[][];

function excelCellValue(v: unknown): Cell {
  if (v === null || v === undefined) return null;
  if (v instanceof Date) {
    const iso = v.toISOString();
    return iso.endsWith("T00:00:00.000Z") ? iso.slice(0, 10) : iso.replace("T", " ").slice(0, 19);
  }
  if (typeof v === "number" || typeof v === "string" || typeof v === "boolean") return v;
  if (typeof v === "object") {
    const o = v as Record<string, unknown>;
    if ("result" in o) return excelCellValue(o.result); // formula
    if ("richText" in o && Array.isArray(o.richText)) {
      return (o.richText as { text: string }[]).map((t) => t.text).join("");
    }
    if ("text" in o) return excelCellValue(o.text); // hyperlink
    if ("error" in o) return null;
  }
  return String(v);
}

/**
 * Excel files made by some tools (Python/openpyxl, Google Sheets exports, AI-made sheets) store
 * tables and charts in a way the Excel reader trips over ("Cannot read properties of undefined").
 * We only need the cell values, so this takes the tables, charts and pictures out and leaves the data.
 */
async function withoutTablesAndDrawings(buf: ArrayBuffer): Promise<ArrayBuffer> {
  const JSZip = (await import("jszip")).default;
  const zip = await JSZip.loadAsync(buf);
  for (const path of Object.keys(zip.files)) {
    if (/^xl\/(tables|drawings|charts)\//i.test(path)) {
      zip.remove(path);
    } else if (/^xl\/worksheets\/[^/]+\.xml$/i.test(path)) {
      const xml = await zip.file(path)!.async("string");
      zip.file(
        path,
        xml
          .replace(/<tableParts\b[\s\S]*?<\/tableParts>|<tableParts\b[^>]*\/>/g, "")
          .replace(/<(drawing|legacyDrawing|legacyDrawingHF|picture)\b[^>]*\/>/g, ""),
      );
    } else if (/^xl\/worksheets\/_rels\/[^/]+\.rels$/i.test(path)) {
      const xml = await zip.file(path)!.async("string");
      zip.file(path, xml.replace(/<Relationship\b[^>]*Type="[^"]*\/(table|drawing|vmlDrawing|image)"[^>]*\/>/g, ""));
    }
  }
  return zip.generateAsync({ type: "arraybuffer" });
}

async function readExcel(file: File): Promise<{ sheet: string; grid: Grid }[]> {
  const ExcelJS = (await import("exceljs")).default;
  let wb = new ExcelJS.Workbook();
  const buf = await file.arrayBuffer();
  try {
    await wb.xlsx.load(buf);
  } catch {
    // Retry with only the cell data (see withoutTablesAndDrawings).
    wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await withoutTablesAndDrawings(buf));
  }
  const sheets: { sheet: string; grid: Grid }[] = [];
  wb.eachSheet((ws) => {
    const grid: Grid = [];
    ws.eachRow({ includeEmpty: true }, (row, rowNumber) => {
      const values = row.values as unknown[]; // 1-based
      const cells: Cell[] = [];
      for (let i = 1; i < values.length; i++) cells.push(excelCellValue(values[i]));
      grid[rowNumber - 1] = cells;
    });
    for (let i = 0; i < grid.length; i++) if (!grid[i]) grid[i] = [];
    if (grid.length) sheets.push({ sheet: ws.name, grid });
  });
  return sheets;
}

function parseCsv(text: string): Grid {
  const parsed = Papa.parse<string[]>(text.replace(/^﻿/, ""), { skipEmptyLines: false });
  return parsed.data as Grid;
}

async function createTable(name: string, source: string, grid: Grid, taken: Set<string>): Promise<TableInfo | null> {
  const { columns, rows, report, quality } = cleanTable(grid);
  if (columns.length === 0) return null;
  const tableName = uniqueName(toIdentifier(name, "data"), taken);
  return { name: tableName, source, rowCount: rows.length, columns: await writeTable(tableName, columns, rows), cleaning: report, quality };
}

/** Creates (or replaces) a table in the browser's database and returns its columns with their types. */
async function writeTable(tableName: string, columns: string[], rows: Cell[][]): Promise<ColumnInfo[]> {
  const csv = Papa.unparse({ fields: columns, data: rows.map((r) => r.map((v) => (v === null ? "" : v))) });
  const db = await getDb();
  const fileName = `${tableName}_${Date.now()}.csv`;
  await db.registerFileText(fileName, csv);
  await execute(
    `CREATE OR REPLACE TABLE ${quoteIdent(tableName)} AS SELECT * FROM read_csv_auto('${fileName}', header = true, sample_size = -1, all_varchar = false)`,
  );
  await db.dropFile(fileName).catch(() => {}); // don't keep a second copy of the data in memory
  const desc = await runQuery(`DESCRIBE ${quoteIdent(tableName)}`);
  return desc.rows.map((r) => ({ name: String(r.column_name), type: String(r.column_type) }));
}

/** An uploaded file or Google Sheet added before problems were fixed automatically, that still has some. */
export const needsCleaning = (t: TableInfo) =>
  !t.recordsListId &&
  Boolean(t.sheetUrl || / › /.test(t.source) || /\.(csv|tsv|txt)$/i.test(t.source)) &&
  Boolean(t.quality && !t.quality.fixed && t.quality.issues.length);

/** Cleans such a table where it is, so the file doesn't have to be uploaded again. */
export async function cleanAgain(t: TableInfo): Promise<TableInfo> {
  const { columns, rows, report, quality } = cleanTable(parseCsv(await tableCsv(t.name)));
  if (!columns.length) return t;
  const earlier = (t.quality?.issues ?? []).filter((i) => i.kind === "duplicate_rows");
  const add = (key: "duplicateRowsRemoved" | "numbersFixed" | "datesFixed" | "blanksStandardized") => t.cleaning[key] + report[key];
  return {
    ...t,
    rowCount: rows.length,
    columns: await writeTable(t.name, columns, rows),
    cleaning: {
      ...t.cleaning,
      rowsOut: rows.length,
      duplicateRowsRemoved: add("duplicateRowsRemoved"),
      numbersFixed: add("numbersFixed"),
      datesFixed: add("datesFixed"),
      blanksStandardized: add("blanksStandardized"),
      spellingsUnified: (t.cleaning.spellingsUnified ?? 0) + (report.spellingsUnified ?? 0),
      spellingExamples: [...(t.cleaning.spellingExamples ?? []), ...(report.spellingExamples ?? [])].slice(0, 3),
    },
    quality: { ...quality, fixed: [...earlier, ...(quality.fixed ?? [])], fileRowNumbers: false },
  };
}

/** Runs the data check on a table already in the browser (for tables loaded before the check existed). */
export async function checkTable(t: TableInfo): Promise<TableInfo> {
  const res = await runQuery(`SELECT * FROM ${quoteIdent(t.name)}`);
  const cols = res.columns.map((c) => c.name);
  return { ...t, quality: checkQuality(cols, res.rows.map((r) => cols.map((c) => r[c] ?? null))) };
}

/** Reads the first sheet of an Excel/CSV file and tidies it (header row, blanks, numbers, dates). Used by records import. */
export async function readFileTable(file: File): Promise<{ columns: string[]; rows: Cell[][] }> {
  const lower = file.name.toLowerCase();
  let grid: Grid;
  if (lower.endsWith(".xlsx") || lower.endsWith(".xlsm")) {
    const sheets = await readExcel(file);
    if (!sheets.length) throw new Error("That file has no data.");
    grid = sheets[0].grid;
  } else if (lower.endsWith(".csv") || lower.endsWith(".txt") || lower.endsWith(".tsv")) {
    grid = parseCsv(await file.text());
  } else {
    throw new Error("Please choose an Excel (.xlsx) or CSV file.");
  }
  const { columns, rows } = cleanGrid(grid);
  return { columns, rows };
}

/** Loads an uploaded Excel or CSV file. Each Excel sheet becomes its own table. */
export async function loadFile(file: File, taken: Set<string>): Promise<TableInfo[]> {
  const base = file.name.replace(/\.[^.]+$/, "");
  const lower = file.name.toLowerCase();
  if (lower.endsWith(".xls")) {
    throw new Error("Old .xls files are not supported. Open it in Excel and save as .xlsx, then upload again.");
  }
  if (lower.endsWith(".xlsx") || lower.endsWith(".xlsm")) {
    const sheets = await readExcel(file);
    const out: TableInfo[] = [];
    for (const { sheet, grid } of sheets) {
      const name = sheets.length > 1 ? `${base}_${sheet}` : base;
      const t = await createTable(name, `${file.name} › ${sheet}`, grid, taken);
      if (t) out.push(t);
    }
    return out;
  }
  if (lower.endsWith(".csv") || lower.endsWith(".txt") || lower.endsWith(".tsv")) {
    const t = await createTable(base, file.name, parseCsv(await file.text()), taken);
    return t ? [t] : [];
  }
  throw new Error("Please upload an Excel (.xlsx) or CSV file.");
}

/** Loads a Google Sheet tab that is shared as "Anyone with the link can view". */
export async function loadGoogleSheet(url: string, taken: Set<string>): Promise<TableInfo[]> {
  const res = await fetch(`/api/sheet?url=${encodeURIComponent(url)}`);
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error ?? "Could not read that Google Sheet.");
  }
  let csv: string;
  try {
    csv = await res.text();
  } catch {
    throw new Error("This sheet is too large (over 50 MB) or the connection dropped. Download it as .xlsx and upload the file instead.");
  }
  const t = await createTable("google_sheet", "Google Sheet", parseCsv(csv), taken);
  return t ? [{ ...t, sheetUrl: url.trim() }] : [];
}

export async function dropTable(name: string): Promise<void> {
  await execute(`DROP TABLE IF EXISTS ${quoteIdent(name)}`);
}
