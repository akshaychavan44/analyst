"use client";

import { createClient } from "@/lib/supabase/client";
import { getDb, quoteIdent, execute } from "@/lib/data/duckdb";
import type { TableInfo } from "@/lib/data/types";

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: init?.body ? { "content-type": "application/json", ...init?.headers } : init?.headers,
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? `Request failed (${res.status}).`);
  return body as T;
}
export { api };

/** Tables a query uses (by name). Falls back to all tables if none are named. */
export function tablesUsed(sql: string, tables: TableInfo[]): TableInfo[] {
  const lower = sql.toLowerCase();
  const used = tables.filter((t) => new RegExp(`(^|[^a-z0-9_])${t.name}([^a-z0-9_]|$)`).test(lower));
  return used.length ? used : tables;
}

/**
 * Copies a table from the browser into the app's private cloud storage
 * (as a CSV file), so reports can be re-run on the server.
 */
export async function uploadTable(t: TableInfo, asName = t.name): Promise<void> {
  const { path, token } = await api<{ path: string; token: string }>("/api/datasets", {
    method: "POST",
    body: JSON.stringify({
      name: asName,
      source: t.source,
      sheetUrl: t.sheetUrl ?? null,
      recordsListId: t.recordsListId ?? null,
      rowCount: t.rowCount,
      columns: t.columns,
    }),
  });
  const db = await getDb();
  const file = `upload_${asName}_${Date.now()}.csv`;
  await execute(`COPY ${quoteIdent(t.name)} TO '${file}' (FORMAT CSV, HEADER)`);
  const bytes = await db.copyFileToBuffer(file);
  await db.dropFile(file).catch(() => {});
  const blob = new Blob([new Uint8Array(bytes)], { type: "text/csv" });
  const { error } = await createClient().storage.from("datasets").uploadToSignedUrl(path, token, blob, { upsert: true });
  if (error) throw new Error(`Could not upload ${t.name}: ${error.message}`);
}
