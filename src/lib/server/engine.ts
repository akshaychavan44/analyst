import "server-only";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import Papa from "papaparse";
import { DuckDBInstance, type DuckDBConnection } from "@duckdb/node-api";
import { cleanGrid, unifySpellings } from "@/lib/data/clean";
import { SHEET_MAX_BYTES, sheetExportUrl } from "@/lib/data/sheet-url";
import { checkReadOnly, stripSemicolon } from "@/lib/data/sql-guard";
import type { Cell, QueryResult } from "@/lib/data/types";
import { download } from "./storage";
import { listRows } from "./records";

export interface DatasetRow {
  name: string;
  sheet_url: string | null;
  storage_path: string;
  records_list_id?: string | null;
  user_id?: string;
}

const quoteIdent = (name: string) => `"${name.replace(/"/g, '""')}"`;
const quoteLit = (s: string) => `'${s.replace(/'/g, "''")}'`;

function toCell(value: unknown, type: string): Cell {
  if (value === null || value === undefined) return null;
  if (typeof value === "bigint") return Number(value);
  if (value instanceof Date) {
    const iso = value.toISOString();
    return /^DATE$/i.test(type) ? iso.slice(0, 10) : iso.replace("T", " ").slice(0, 19);
  }
  if (typeof value === "number" || typeof value === "string" || typeof value === "boolean") return value;
  const n = Number(value);
  return Number.isNaN(n) ? String(value) : n;
}

/** Fetches a Google Sheet as CSV and cleans it the same way the browser does on upload. */
async function sheetCsv(sheetUrl: string): Promise<string> {
  const target = sheetExportUrl(sheetUrl);
  if (!target) throw new Error("Bad Google Sheet link.");
  const res = await fetch(target, { redirect: "follow", cache: "no-store" });
  const type = res.headers.get("content-type") ?? "";
  if (!res.ok || type.includes("text/html")) throw new Error("The Google Sheet is no longer shared as 'Anyone with the link'.");
  const text = await res.text();
  if (text.length > SHEET_MAX_BYTES) throw new Error("The Google Sheet is too large.");
  const grid = Papa.parse<string[]>(text.replace(/^﻿/, ""), { skipEmptyLines: false }).data as Cell[][];
  const { columns, rows } = cleanGrid(grid);
  unifySpellings(columns, rows);
  if (!columns.length) throw new Error("The Google Sheet is empty.");
  return Papa.unparse({ fields: columns, data: rows.map((r) => r.map((v) => (v === null ? "" : v))) });
}

async function loadTable(conn: DuckDBConnection, dir: string, d: DatasetRow, notes: string[]) {
  const table = quoteIdent(d.name);
  if (d.records_list_id && d.user_id) {
    // Records (customers/employees) are read live, so a scheduled report always has the latest list.
    try {
      const rows = await listRows(d.records_list_id, d.user_id);
      if (rows.length) {
        const file = path.join(dir, `${d.name}.csv`);
        await writeFile(file, Papa.unparse(rows));
        await conn.run(
          `CREATE OR REPLACE TABLE ${table} AS SELECT * FROM read_csv_auto(${quoteLit(file)}, header = true, sample_size = -1)`,
        );
        return;
      }
    } catch (e) {
      notes.push(`${d.name}: used the last saved copy because the records could not be read (${(e as Error).message})`);
    }
  }
  if (d.sheet_url) {
    try {
      const file = path.join(dir, `${d.name}.csv`);
      await writeFile(file, await sheetCsv(d.sheet_url));
      await conn.run(
        `CREATE OR REPLACE TABLE ${table} AS SELECT * FROM read_csv_auto(${quoteLit(file)}, header = true, sample_size = -1)`,
      );
      return;
    } catch (e) {
      notes.push(`${d.name}: used the last saved copy because the live Google Sheet could not be read (${(e as Error).message})`);
    }
  }
  const file = path.join(dir, `${d.name}.csv`);
  await writeFile(file, await download(d.storage_path));
  await conn.run(
    `CREATE OR REPLACE TABLE ${table} AS SELECT * FROM read_csv_auto(${quoteLit(file)}, header = true, sample_size = -1)`,
  );
}

/**
 * Loads the report's tables into a fresh in-memory DuckDB (Google Sheets are
 * re-read live; uploaded files come from storage), then runs its SQL.
 */
export async function runOnServer(
  sql: string,
  datasets: DatasetRow[],
  maxRows = 5000,
): Promise<{ result: QueryResult; notes: string[] }> {
  const blocked = checkReadOnly(sql);
  if (blocked) throw new Error(blocked);

  const dir = await mkdtemp(path.join(tmpdir(), "analyst-"));
  const instance = await DuckDBInstance.create(":memory:", { threads: "2", memory_limit: "1GB" });
  const conn = await instance.connect();
  const notes: string[] = [];
  try {
    for (const d of datasets) await loadTable(conn, dir, d, notes);
    // From here on the query can only see the loaded tables, never files or the internet.
    await conn.run("SET enable_external_access = false");
    await conn.run("SET lock_configuration = true");

    const reader = await conn.runAndReadUntil(stripSemicolon(sql), maxRows);
    const names = reader.columnNames();
    const types = reader.columnTypes().map(String);
    const rows = reader.getRowObjectsJS().slice(0, maxRows).map((r) => {
      const out: Record<string, Cell> = {};
      names.forEach((n, i) => (out[n] = toCell(r[n], types[i])));
      return out;
    });
    return { result: { columns: names.map((n, i) => ({ name: n, type: types[i] })), rows }, notes };
  } finally {
    conn.closeSync();
    instance.closeSync();
    await rm(dir, { recursive: true, force: true });
  }
}
