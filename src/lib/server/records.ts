import "server-only";
import type { FieldDef, RecordData, RecordList, RecordRow } from "@/lib/records/fields";
import { uniqueValue, validateRecord } from "@/lib/records/fields";
import { db } from "./db";

const iso = (v: unknown) => (v instanceof Date ? v.toISOString() : String(v ?? ""));

export function toList(row: Record<string, unknown>): RecordList {
  return {
    id: String(row.id),
    name: String(row.name),
    kind: row.kind as RecordList["kind"],
    fields: row.fields as FieldDef[],
    count: row.count === undefined ? undefined : Number(row.count),
    created_at: iso(row.created_at),
  };
}

export const toRow = (row: Record<string, unknown>): RecordRow => ({
  id: String(row.id),
  data: row.data as RecordData,
  updated_at: iso(row.updated_at),
});

export async function getList(userId: string, id: string): Promise<RecordList | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const sql = await db();
  const [row] = await sql`select * from record_lists where id = ${id} and user_id = ${userId}`;
  return row ? toList(row) : null;
}

export interface SaveOutcome {
  added: number;
  updated: number;
  /** Rows that were not saved, with the reasons (row = position in the import, from 1). */
  rejected: { row: number; errors: string[] }[];
}

/**
 * Validates and saves records. In "update" mode a record whose unique field (e.g. Customer ID)
 * already exists replaces that record; otherwise duplicates are rejected.
 * With `id`, edits that one record.
 */
export async function saveRecords(
  userId: string,
  list: RecordList,
  rows: Record<string, unknown>[],
  opts: { mode: "add" | "update"; id?: string } = { mode: "add" },
): Promise<SaveOutcome> {
  const sql = await db();
  const uniques = list.fields.filter((f) => f.unique);
  // Existing values of unique fields → record id.
  const taken = new Map<string, Map<string, string>>();
  if (uniques.length) {
    const existing = await sql`select id, data from records where list_id = ${list.id}`;
    for (const f of uniques) {
      const m = new Map<string, string>();
      for (const r of existing) {
        const v = uniqueValue((r.data as RecordData)[f.key] ?? null);
        if (v !== null) m.set(v, r.id as string);
      }
      taken.set(f.key, m);
    }
  }

  const out: SaveOutcome = { added: 0, updated: 0, rejected: [] };
  const inserts: RecordData[] = [];
  const updates: { id: string; data: RecordData }[] = [];

  const seen = new Map(uniques.map((f) => [f.key, new Set<string>()]));
  rows.forEach((input, i) => {
    const { data, errors } = validateRecord(list.fields, input);
    let target = opts.id ?? null;
    for (const f of uniques) {
      const v = uniqueValue(data[f.key] ?? null);
      if (v === null) continue;
      const owner = taken.get(f.key)!.get(v);
      if (seen.get(f.key)!.has(v)) {
        errors.push(`${f.label} “${data[f.key]}” appears more than once in this import`);
        continue;
      }
      if (!owner || owner === target) continue;
      if (opts.mode === "update" && !opts.id && !target) target = owner;
      else errors.push(`${f.label} “${data[f.key]}” is already used by another record`);
    }
    if (errors.length) return out.rejected.push({ row: i + 1, errors });
    if (target) {
      updates.push({ id: target, data });
    } else {
      inserts.push(data);
    }
    // Later rows in the same import can't reuse these values.
    for (const f of uniques) {
      const v = uniqueValue(data[f.key] ?? null);
      if (v !== null) seen.get(f.key)!.add(v);
    }
  });

  for (let i = 0; i < inserts.length; i += 500) {
    const chunk = inserts.slice(i, i + 500).map((data) => ({ user_id: userId, list_id: list.id, data: sql.json(data) }));
    await sql`insert into records ${sql(chunk, "user_id", "list_id", "data")}`;
  }
  for (const u of updates) {
    await sql`update records set data = ${sql.json(u.data)}, updated_at = now() where id = ${u.id} and list_id = ${list.id}`;
  }
  out.added = inserts.length;
  out.updated = updates.length;
  return out;
}

/** All records of a list as plain rows (used by the AI questions and by scheduled reports). */
export async function listRows(listId: string, userId: string, limit = 50000): Promise<RecordData[]> {
  const sql = await db();
  const rows = await sql`select r.data from records r join record_lists l on l.id = r.list_id
    where r.list_id = ${listId} and l.user_id = ${userId} order by r.created_at limit ${limit}`;
  return rows.map((r) => r.data as RecordData);
}
