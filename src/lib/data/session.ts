"use client";

import { execute, getDb, quoteIdent, runQuery, shutdownDb } from "./duckdb";
import { createClient } from "@/lib/supabase/client";
import { authBypass, supabaseConfigured } from "@/lib/supabase/config";
import type { TableInfo } from "./types";

/**
 * Keeps the user's loaded tables (and recent answers) in the browser's own
 * storage (IndexedDB), so a page reload, a phone switching apps, or moving
 * between pages, or signing out and back in, never loses the data. Nothing here leaves
 * the device. Each account has its own store, so people sharing a browser never see
 * each other's files in the app.
 */
const OLD_DB_NAME = "analyst"; // one store for everybody, used until 2026-12-29
const STORE = "kv";

let dbName: Promise<string> | null = null;

/** The signed-in account's store. Fixed for the life of the page (signing in always reloads it). */
function storeName(): Promise<string> {
  if (!dbName) {
    dbName = (async () => {
      const session = supabaseConfigured ? (await createClient().auth.getSession()).data.session : null;
      const owner = session?.user.id ?? (authBypass || !supabaseConfigured ? "local" : null);
      if (!owner) throw new Error("Not signed in");
      const name = `${OLD_DB_NAME}-${owner}`;
      await adoptOldStore(name).catch((e) => console.warn("Could not move older saved files", e));
      return name;
    })().catch((e) => {
      dbName = null;
      throw e;
    });
  }
  return dbName;
}

/** Moves files saved before each account had its own store to the account now signed in. */
async function adoptOldStore(name: string): Promise<void> {
  const old = await new Promise<IDBDatabase | null>((resolve) => {
    const req = indexedDB.open(OLD_DB_NAME);
    req.onupgradeneeded = () => req.transaction?.abort(); // it doesn't exist: don't create it
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => resolve(null);
  });
  if (!old) return;
  const entries = await new Promise<[string, unknown][]>((resolve, reject) => {
    const found: [string, unknown][] = [];
    const tx = old.transaction(STORE, "readonly");
    const req = tx.objectStore(STORE).openCursor();
    req.onsuccess = () => {
      const cursor = req.result;
      if (!cursor) return;
      found.push([String(cursor.key), cursor.value]);
      cursor.continue();
    };
    tx.oncomplete = () => resolve(found);
    tx.onerror = () => reject(tx.error);
  }).finally(() => old.close());
  const target = await openIdb(name);
  await new Promise<void>((resolve, reject) => {
    const tx = target.transaction(STORE, "readwrite");
    // "add" keeps anything this account already has.
    for (const [key, value] of entries) tx.objectStore(STORE).add(value, key).onerror = (e) => {
      e.preventDefault();
      e.stopPropagation();
    };
    tx.oncomplete = () => resolve();
    tx.onerror = tx.onabort = () => reject(tx.error);
  }).finally(() => target.close());
  await deleteStore(OLD_DB_NAME);
}

function openIdb(name: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(name, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idb<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  const db = await openIdb(await storeName());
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
 * Whether loaded files and answers are kept on this device between visits (default yes),
 * including after signing out. When off (shared computers), data lives only in the open tab
 * and is gone when the tab closes, on sign-out, or after 30 minutes without use.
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

function deleteStore(name: string): Promise<void> {
  return new Promise<void>((resolve) => {
    const req = indexedDB.deleteDatabase(name);
    req.onsuccess = req.onerror = req.onblocked = () => resolve();
  });
}

/** Deletes what this account saved on this device. */
async function deleteSaved(): Promise<void> {
  try {
    await deleteStore(await storeName());
  } catch {
    /* not signed in: nothing of this account to delete */
  }
}

/**
 * Removes everything kept on this device and stops the in-browser database, so the
 * data is also dropped from memory (used by Settings, and by the function below).
 */
export async function clearDevice(): Promise<void> {
  await shutdownDb();
  await deleteSaved();
}

/** On sign-out: files stay for the next sign-in, unless "Keep my files on this device" is off. */
export async function clearUnlessKept(): Promise<void> {
  if (!keepOnDevice()) await clearDevice();
}
