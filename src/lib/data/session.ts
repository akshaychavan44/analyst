"use client";

import { execute, getDb, quoteIdent, runQuery, shutdownDb } from "./duckdb";
import type { TableInfo } from "./types";

/**
 * Keeps the user's loaded tables (and recent answers) in the browser's own
 * storage (IndexedDB), so a page reload, a phone switching apps, or moving
 * between pages never loses the data. Nothing here leaves the device.
 */
const DB_NAME = "analyst";
const STORE = "kv";

function openIdb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idb<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  const db = await openIdb();
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const req = fn(tx.objectStore(STORE));
    tx.oncomplete = () => {
      db.close();
      resolve(req.result as T);
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error);
    };
  });
}

const KEEP_KEY = "analyst.keepOnDevice";

/**
 * Whether loaded files and answers are kept on this device between visits (default yes).
 * When off, data lives only in the open tab and is gone when the tab closes.
 * Only this yes/no choice is stored in localStorage, never any data.
 */
export function keepOnDevice(): boolean {
  try {
    return localStorage.getItem(KEEP_KEY) !== "off";
  } catch {
    return true;
  }
}

export async function setKeepOnDevice(on: boolean): Promise<void> {
  try {
    localStorage.setItem(KEEP_KEY, on ? "on" : "off");
  } catch {
    /* ignore */
  }
  if (!on) await deleteSaved();
}

const get = <T>(key: string) => idb<T | undefined>("readonly", (s) => s.get(key));
const put = (key: string, value: unknown) => idb<IDBValidKey>("readwrite", (s) => s.put(value, key));
const del = (key: string) => idb<undefined>("readwrite", (s) => s.delete(key));

/** Saves a loaded table so it comes back after a reload. Best effort: failures are ignored. */
export async function rememberTable(t: TableInfo): Promise<void> {
  if (!keepOnDevice()) return;
  try {
    const db = await getDb();
    const file = `keep_${t.name}_${Date.now()}.csv`;
    await execute(`COPY ${quoteIdent(t.name)} TO '${file}' (FORMAT CSV, HEADER)`);
    const bytes = await db.copyFileToBuffer(file);
    await db.dropFile(file).catch(() => {});
    await put(`table:${t.name}`, { info: t, csv: new TextDecoder().decode(bytes) });
    const names = (await get<string[]>("tables")) ?? [];
    if (!names.includes(t.name)) await put("tables", [...names, t.name]);
  } catch (e) {
    console.warn("Could not keep table for later", e);
  }
}

export async function forgetTable(name: string): Promise<void> {
  try {
    await del(`table:${name}`);
    const names = (await get<string[]>("tables")) ?? [];
    await put("tables", names.filter((n) => n !== name));
  } catch {
    /* ignore */
  }
}

async function exists(name: string): Promise<boolean> {
  try {
    await runQuery(`SELECT 1 FROM ${quoteIdent(name)} LIMIT 0`);
    return true;
  } catch {
    return false;
  }
}

/** Brings back every saved table (reloading it into the in-browser database if needed). */
export async function restoreTables(): Promise<TableInfo[]> {
  const out: TableInfo[] = [];
  try {
    const names = (await get<string[]>("tables")) ?? [];
    for (const name of names) {
      const saved = await get<{ info: TableInfo; csv: string }>(`table:${name}`);
      if (!saved) continue;
      if (!(await exists(name))) {
        const db = await getDb();
        const file = `restore_${name}_${Date.now()}.csv`;
        await db.registerFileText(file, saved.csv);
        await execute(
          `CREATE OR REPLACE TABLE ${quoteIdent(name)} AS SELECT * FROM read_csv_auto('${file}', header = true, sample_size = -1)`,
        );
        await db.dropFile(file).catch(() => {});
      }
      out.push(saved.info);
    }
  } catch (e) {
    console.warn("Could not restore tables", e);
  }
  return out;
}

export async function saveAnswers<T>(answers: T[]): Promise<void> {
  if (!keepOnDevice()) return;
  try {
    await put("answers", answers.slice(-20));
  } catch {
    /* ignore */
  }
}

export async function loadAnswers<T>(): Promise<T[]> {
  try {
    return (await get<T[]>("answers")) ?? [];
  } catch {
    return [];
  }
}

function deleteSaved(): Promise<void> {
  return new Promise<void>((resolve) => {
    const req = indexedDB.deleteDatabase(DB_NAME);
    req.onsuccess = req.onerror = req.onblocked = () => resolve();
  });
}

/**
 * Removes everything kept on this device and stops the in-browser database, so the
 * data is also dropped from memory (used by Settings, sign-out and the idle timer).
 */
export async function clearDevice(): Promise<void> {
  await shutdownDb();
  await deleteSaved();
}
