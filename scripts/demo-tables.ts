/** The demo workbook, cleaned the way the app does it, in a native DuckDB: shared by the checks before every build. */
import path from "node:path";
import { DuckDBInstance } from "@duckdb/node-api";
import ExcelJS from "exceljs";
import Papa from "papaparse";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { TEST_FILE } from "../src/lib/accuracy/match";
import { cleanTable } from "../src/lib/data/autofix";
import { toIdentifier } from "../src/lib/data/clean";
import type { Cell, TableInfo } from "../src/lib/data/types";

const value = (x: unknown): Cell =>
  x == null ? null : x instanceof Date ? x.toISOString().slice(0, 10) : typeof x === "object" ? (((x as { result?: Cell }).result ?? null) as Cell) : (x as Cell);

export const toCell = (v: unknown): Cell =>
  v === null || v === undefined ? null : typeof v === "string" || typeof v === "number" || typeof v === "boolean" ? v : Number.isNaN(Number(v)) ? String(v) : Number(v);

export async function demoTables() {
  const conn = await (await DuckDBInstance.create(":memory:")).connect();
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(path.join(__dirname, "..", "public", "demo", "AskSheet_Demo.xlsx"));
  const tables: TableInfo[] = [];
  const dir = mkdtempSync(path.join(tmpdir(), "asksheet-"));
  for (const ws of wb.worksheets) {
    const grid: Cell[][] = [];
    ws.eachRow({ includeEmpty: true }, (row, n) => (grid[n - 1] = Array.from((row.values as unknown[]).slice(1), value)));
    for (let i = 0; i < grid.length; i++) grid[i] ??= [];
    const { columns, rows, report } = cleanTable(grid);
    const file = path.join(dir, `${ws.name}.csv`);
    writeFileSync(file, Papa.unparse({ fields: columns, data: rows }));
    const name = toIdentifier(`${TEST_FILE.replace(/\.xlsx$/, "")}_${ws.name}`, "data");
    await conn.run(`CREATE TABLE ${name} AS SELECT * FROM read_csv_auto('${file.replace(/'/g, "''")}', header = true, sample_size = -1)`);
    const described = (await conn.runAndReadAll(`DESCRIBE ${name}`)).getRowObjectsJS();
    tables.push({
      name,
      source: `${TEST_FILE} › ${ws.name}`,
      rowCount: rows.length,
      columns: described.map((c) => ({ name: String(c.column_name), type: String(c.column_type) })),
      cleaning: report,
    });
  }
  rmSync(dir, { recursive: true, force: true });
  return { conn, tables };
}
