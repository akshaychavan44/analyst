/**
 * Proves the answer key of the 100-question accuracy test (src/lib/accuracy) without the AI: cleans the demo
 * workbook the way the app does, runs a known-good query for each question, and compares with the key.
 * The real test, with the real Gemini, is the "Accuracy test" page in the app (admin only).
 * Run with: npm run test:accuracy
 */
import path from "node:path";
import { DuckDBInstance } from "@duckdb/node-api";
import ExcelJS from "exceljs";
import Papa from "papaparse";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { findMistake, QUESTIONS, TEST_FILE, type Expect } from "../src/lib/accuracy/match";
import { cleanTable } from "../src/lib/data/autofix";
import { toIdentifier } from "../src/lib/data/clean";
import type { Cell, QueryResult } from "../src/lib/data/types";

const value = (x: unknown): Cell =>
  x == null ? null : x instanceof Date ? x.toISOString().slice(0, 10) : typeof x === "object" ? (((x as { result?: Cell }).result ?? null) as Cell) : (x as Cell);

const toCell = (v: unknown): Cell =>
  v === null || v === undefined ? null : typeof v === "string" || typeof v === "number" || typeof v === "boolean" ? v : Number.isNaN(Number(v)) ? String(v) : Number(v);

async function main() {
  const conn = await (await DuckDBInstance.create(":memory:")).connect();
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(path.join(__dirname, "..", "public", "demo", "AskSheet_Demo.xlsx"));
  const dir = mkdtempSync(path.join(tmpdir(), "asksheet-"));
  for (const ws of wb.worksheets) {
    const grid: Cell[][] = [];
    ws.eachRow({ includeEmpty: true }, (row, n) => (grid[n - 1] = Array.from((row.values as unknown[]).slice(1), value)));
    for (let i = 0; i < grid.length; i++) grid[i] ??= [];
    const { columns, rows } = cleanTable(grid);
    const file = path.join(dir, `${ws.name}.csv`);
    writeFileSync(file, Papa.unparse({ fields: columns, data: rows }));
    const name = toIdentifier(`${TEST_FILE.replace(/\.xlsx$/, "")}_${ws.name}`, "data");
    await conn.run(`CREATE TABLE ${name} AS SELECT * FROM read_csv_auto('${file.replace(/'/g, "''")}', header = true, sample_size = -1)`);
  }
  rmSync(dir, { recursive: true, force: true });

  let failures = 0;
  const fail = (msg: string) => {
    failures++;
    console.log(`  ✗ ${msg}`);
  };
  for (const q of QUESTIONS) {
    const r = await conn.runAndReadAll(q.sql);
    const columns = r.columnNames().map((name) => ({ name, type: "" }));
    const rows = r.getRowObjectsJS().map((row) => Object.fromEntries(columns.map((c) => [c.name, toCell(row[c.name])])));
    const result: QueryResult = { columns, rows };
    const wrong = findMistake(q.expect, result);
    if (wrong) fail(`${q.id}. ${q.question}: ${wrong}`);
    // The same answer with every number changed must be caught, or the test would prove nothing.
    const off: QueryResult = { columns, rows: rows.map((row) => Object.fromEntries(Object.entries(row).map(([k, v]) => [k, typeof v === "number" ? v * 1.02 + 1 : v]))) };
    const hasNumber = q.expect.value !== undefined || q.expect.count !== undefined || q.expect.groups;
    if (hasNumber && !findMistake(q.expect, off)) fail(`${q.id}. ${q.question}: a wrong number was not noticed`);
  }
  const one = (v: Cell): QueryResult => ({ columns: [{ name: "v", type: "" }], rows: [{ v }] });
  const cases: [string, Expect, QueryResult | null, string, boolean][] = [
    ["a month may be written in words", { top: "2026-10" }, one("October 2026"), "", true],
    ["another month is wrong", { top: "2026-10" }, one("2026-09"), "", false],
    ["a percent may be a fraction", { value: 92.61, percent: true }, one(0.9261), "", true],
    ["an answer in words", { value: 18 }, null, "There are 18 products in the list.", true],
    ["a wrong answer in words", { value: 18 }, null, "There are 17 products in the list.", false],
    ["an extra name in a list", { list: ["East"] }, { columns: [{ name: "v", type: "" }], rows: [{ v: "East" }, { v: "West" }] }, "", false],
  ];
  for (const [name, e, result, text, right] of cases) if ((findMistake(e, result, text) === null) !== right) fail(name);

  if (QUESTIONS.length !== 100) fail(`there are ${QUESTIONS.length} questions`);
  console.log(failures ? `\n${failures} problem(s) with the accuracy test.` : "All 100 accuracy answers match the demo file.");
  process.exit(failures ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
