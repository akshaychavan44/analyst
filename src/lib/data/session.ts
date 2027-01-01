"use client";

import { execute, getDb, quoteIdent, runQuery, shutdownDb } from "./duckdb";
import { createClient } from "@/lib/supabase/client";
import { authBypass, supabaseConfigured } from "@/lib/supabase/config";
import type { TableInfo } from "./types";

/**
 * Keeps the user's loaded tables (and recent answers) in the browser's own
 * storage (IndexedDB), so a page reload, a phone switching apps, or moving
 * between pages, or signing out and back in, never loses the data. Cloud copies are
 * handled in cloud.ts. Each account has its own store, so people sharing a browser never see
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
 * including after signing out. When off (shared computers), data on this device lives
 * only in the open tab, and 30 minutes without use signs the person out.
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

/** A table's rows as CSV text. */
export async function tableCsv(name: string): Promise<string> {
  const db = await getDb();
  const file = `keep_${name}_${Date.now()}.csv`;
  await execute(`COPY ${quoteIdent(name)} TO '${file}' (FORMAT CSV, HEADER)`);
  const bytes = await db.copyFileToBuffer(file);
  await db.dropFile(file).catch(() => {});
  return new TextDecoder().decode(bytes);
}

/** Loads CSV text made by tableCsv as a table, with the same column types it had. */
export async function importCsv(t: TableInfo, csv: string): Promise<void> {
  const db = await getDb();
  const file = `restore_${t.name}_${Date.now()}.csv`;
  await db.registerFileText(file, csv);
  const create = `CREATE OR REPLACE TABLE ${quoteIdent(t.name)} AS SELECT * FROM`;
  const lit = (v: string) => `'${v.replace(/'/g, "''")}'`;
  const columns = t.columns.map((c) => `${lit(c.name)}: ${lit(c.type)}`).join(", ");
  try {
    // Known types keep codes like 00123 as text; guessing would turn them into numbers.
    await execute(`${create} read_csv('${file}', header = true, columns = {${columns}})`);
  } catch {
    await execute(`${create} read_csv_auto('${file}', header = true, sample_size = -1)`);
  } finally {
    await db.dropFile(file).catch(() => {});
  }
}

let writing: Promise<void> = Promise.resolve();
/** Runs saves and deletes one after another, so two at once can't lose an entry from the list of tables. */
function inTurn(step: () => Promise<void>): Promise<void> {
  writing = writing.then(step).catch((e) => console.warn("Could not update the files kept on this device", e));
  return writing;
}

/** Saves a loaded table so it comes back after a reload. Best effort: failures are ignored. */
export function rememberTable(t: TableInfo): Promise<void> {
  return inTurn(async () => {
    if (!keepOnDevice()) return;
    await put(`table:${t.name}`, { info: t, csv: await tableCsv(t.name) });
    const names = (await get<string[]>("tables")) ?? [];
    if (!names.includes(t.name)) await put("tables", [...names, t.name]);
  });
}

export function forgetTable(name: string): Promise<void> {
  return inTurn(async () => {
    await del(`table:${name}`);
    const names = (await get<string[]>("tables")) ?? [];
    await put("tables", names.filter((n) => n !== name));
  });
}

/** Which cloud file a table is a copy of (see cloud.ts). */
export interface CloudMark {
  id: string;
  epoch: string;
}
const marks = new Map<string, CloudMark | null>(); // also covers "Keep my files on this device" being off

export async function getMark(name: string): Promise<CloudMark | null> {
  if (!marks.has(name)) marks.set(name, (await get<CloudMark>(`cloud:${name}`).catch(() => undefined)) ?? null);
  return marks.get(name) ?? null;
}

export function setMark(name: string, mark: CloudMark | null): Promise<void> {
  marks.set(name, mark);
  return inTurn(async () => {
    if (!mark) await del(`cloud:${name}`);
    else if (keepOnDevice()) await put(`cloud:${name}`, mark);
  });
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
      // One file that can't be read must not keep the others from coming back.
      try {
        const saved = await get<{ info: TableInfo; csv: string }>(`table:${name}`);
        if (!saved) continue;
        if (!(await exists(name))) {
          await importCsv(saved.info, saved.csv);
        }
        out.push(saved.info);
      } catch (e) {
        console.warn(`Could not restore ${name}`, e);
      }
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
 * data is also dropped from memory (used by Settings, sign-out and the idle timer).
 */
export async function clearDevice(): Promise<void> {
  marks.clear();
  await shutdownDb();
  await deleteSaved();
}
