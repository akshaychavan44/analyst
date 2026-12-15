"use client";

import Papa from "papaparse";
import { execute, getDb, quoteIdent, runQuery } from "@/lib/data/duckdb";
import { checkTable } from "@/lib/data/load";
import type { TableInfo } from "@/lib/data/types";
import { api } from "@/lib/reports/client";
import { toKey, type RecordList, type RecordRow } from "./fields";

/** Table name used for a records list when asking questions, e.g. "Customers" → records_customers. */
export const recordsTableName = (list: Pick<RecordList, "name">) => `records_${toKey(list.name)}`;

/**
 * Loads a records list (customers/employees) into the in-browser database as a table,
 * so it can be asked about, combined with uploaded files, and used in saved reports.
 */
export async function loadRecordsTable(listId: string, taken: Set<string>): Promise<TableInfo> {
  const { list, rows } = await api<{ list: RecordList; rows: RecordRow[] }>(`/api/records/${listId}?all=1`);
  const name = recordsTableName(list);
  const fields = list.fields.map((f) => f.key);
  const csv = Papa.unparse({ fields, data: rows.map((r) => fields.map((k) => r.data[k] ?? "")) });
  const db = await getDb();
  const file = `records_${Date.now()}.csv`;
  await db.registerFileText(file, csv);
  // Dates become real dates and numbers real numbers; everything else stays text (phone numbers keep leading zeros).
  const types = Object.fromEntries(
    list.fields.map((f) => [f.key, f.type === "number" ? "DOUBLE" : f.type === "date" ? "DATE" : "VARCHAR"]),
  );
  await execute(
    `CREATE OR REPLACE TABLE ${quoteIdent(name)} AS SELECT * FROM read_csv('${file}', header = true, columns = ${JSON.stringify(types).replace(/"/g, "'")})`,
  );
  await db.dropFile(file).catch(() => {});
  taken.add(name);
  const desc = await runQuery(`DESCRIBE ${quoteIdent(name)}`);
  const info: TableInfo = {
    name,
    source: `Records: ${list.name}`,
    recordsListId: list.id,
    rowCount: rows.length,
    columns: desc.rows.map((r) => ({ name: String(r.column_name), type: String(r.column_type) })),
    cleaning: {
      rowsIn: rows.length,
      rowsOut: rows.length,
      emptyRowsRemoved: 0,
      emptyColumnsRemoved: 0,
      duplicateRowsRemoved: 0,
      renamedColumns: [],
      numbersFixed: 0,
      datesFixed: 0,
      blanksStandardized: 0,
    },
  };
  return checkTable(info);
}
