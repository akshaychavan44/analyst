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
      // Never download extensions (such as the one that reads web links) while the app runs.
      const conn = await db.connect();
      try {
        await conn.query("SET autoinstall_known_extensions = false");
        await conn.query("SET autoload_known_extensions = false");
      } finally {
        await conn.close();
      }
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

/** Longest a question's query may run in the browser before it is stopped. */
export const QUERY_TIME_LIMIT_MS = 60_000;

/**
 * Runs a query written by the AI or typed by the user, with a time limit, so a very heavy
 * query can't freeze the page. The query is cancelled when the limit is reached.
 */
export async function runLimitedQuery(sql: string, limitMs = QUERY_TIME_LIMIT_MS): Promise<QueryResult> {
  const db = await getDb();
  const conn = await db.connect();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    conn.cancelSent().catch(() => {});
  }, limitMs);
  try {
    const reader = await conn.send(sql);
    const batches = [];
    for await (const batch of reader) batches.push(batch);
    const schema = batches[0]?.schema ?? reader.schema;
    const fields = (schema?.fields ?? []).map((f) => ({ name: f.name, type: String(f.type) }));
    const rows: Record<string, Cell>[] = [];
    for (const batch of batches) {
      for (const row of batch.toArray()) {
        const obj = row.toJSON() as Record<string, unknown>;
        const out: Record<string, Cell> = {};
        for (const f of fields) out[f.name] = toCell(obj[f.name], f.type);
        rows.push(out);
      }
    }
    return { columns: fields, rows };
  } catch (e) {
    if (timedOut) {
      throw new Error(`This query took longer than ${Math.round(limitMs / 1000)} seconds and was stopped. Try asking for less (fewer rows or a shorter period).`);
    }
    throw e;
  } finally {
    clearTimeout(timer);
    await conn.close().catch(() => {});
  }
}

/**
 * Stops the in-browser database and frees its memory (used on sign-out, idle and
 * "clear data"). It starts fresh, empty, the next time it is needed.
 */
export async function shutdownDb(): Promise<void> {
  const current = dbPromise;
  dbPromise = null;
  if (!current) return;
  try {
    await (await current).terminate();
  } catch {
    /* already gone */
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
