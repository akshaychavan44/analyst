"use client";

import type { AsyncDuckDB } from "@duckdb/duckdb-wasm";
import type { Cell, QueryResult } from "./types";

let dbPromise: Promise<AsyncDuckDB> | null = null;

/** Starts DuckDB inside the browser (once). Data never leaves the user's computer. */
export function getDb(): Promise<AsyncDuckDB> {
  if (!dbPromise) {
    dbPromise = (async () => {
      const duckdb = await import("@duckdb/duckdb-wasm");
      // Files are served from public/duckdb (see scripts/copy-duckdb.mjs).
      const base = `${window.location.origin}/duckdb`;
      const bundle = await duckdb.selectBundle({
        mvp: { mainModule: `${base}/duckdb-mvp.wasm`, mainWorker: `${base}/duckdb-browser-mvp.worker.js` },
        eh: { mainModule: `${base}/duckdb-eh.wasm`, mainWorker: `${base}/duckdb-browser-eh.worker.js` },
      });
      const worker = new Worker(bundle.mainWorker!);
      const db = new duckdb.AsyncDuckDB(new duckdb.VoidLogger(), worker);
      await db.instantiate(bundle.mainModule, bundle.pthreadWorker);
      return db;
    })();
  }
  return dbPromise;
}

function toCell(value: unknown, typeName: string): Cell {
  if (value === null || value === undefined) return null;
  if (typeof value === "bigint") return Number(value);
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (/^Date/i.test(typeName) && typeof value === "number") {
    return new Date(value).toISOString().slice(0, 10);
  }
  if (/^Timestamp/i.test(typeName) && typeof value === "number") {
    return new Date(value).toISOString().replace("T", " ").slice(0, 19);
  }
  if (typeof value === "number" || typeof value === "string" || typeof value === "boolean") {
    return value;
  }
  // Decimals and other Arrow objects.
  const asNumber = Number(value);
  return Number.isNaN(asNumber) ? String(value) : asNumber;
}

export async function runQuery(sql: string): Promise<QueryResult> {
  const db = await getDb();
  const conn = await db.connect();
  try {
    const table = await conn.query(sql);
    const fields = table.schema.fields.map((f) => ({ name: f.name, type: String(f.type) }));
    const rows: Record<string, Cell>[] = [];
    for (const row of table.toArray()) {
      const obj = row.toJSON() as Record<string, unknown>;
      const out: Record<string, Cell> = {};
      for (const f of fields) out[f.name] = toCell(obj[f.name], f.type);
      rows.push(out);
    }
    return { columns: fields, rows };
  } finally {
    await conn.close();
  }
}

export async function execute(sql: string): Promise<void> {
  const db = await getDb();
  const conn = await db.connect();
  try {
    await conn.query(sql);
  } finally {
    await conn.close();
  }
}

export const quoteIdent = (name: string) => `"${name.replace(/"/g, '""')}"`;
