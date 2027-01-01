"use client";

import { execute, quoteIdent, runQuery } from "./duckdb";
import { cleanAgain, dropTable } from "./load";
import { keepRows, problemGroups } from "./confirm";
import type { ColumnInfo, TableInfo } from "./types";

/**
 * Monthly files: when a new upload has the same columns as a table that is already here, the person can add
 * its rows to that table, or let it take that table's place. The older table's name stays in both cases, so
 * saved reports and earlier answers keep working.
 */

export type MonthlyChoice = "add" | "replace" | "both";

export interface MonthlyMatch {
  older: string;
  newer: string;
  newRows: number;
  /** Rows of the new file that are already in the older table: these are not added twice. */
  already: number;
  /** Columns only one of the two has. */
  onlyOlder: string[];
  onlyNewer: string[];
  choice: MonthlyChoice;
}

const MONTH_WORD = /(^|_)(jan(uary)?|feb(ruary)?|mar(ch)?|apr(il)?|may|june?|july?|aug(ust)?|sep(t|tember)?|oct(ober)?|nov(ember)?|dec(ember)?|q[1-4]|fy|week|wk|copy|new|final|latest|updated)(?=_|\d|$)/g;
/** "sales_dec_2026" and "sales_jan_2027" are the same kind of file: both become "sales". */
const family = (name: string) => name.replace(MONTH_WORD, "$1").replace(/\d+/g, "").replace(/_+/g, "_").replace(/^_|_$/g, "");

const isUpload = (t: TableInfo) => !t.recordsListId && !t.sheetUrl && !/^(Answer|Appended|Lookup): /.test(t.source);
const sheetOf = (t: TableInfo) => t.source.split(" › ")[1] ?? "";

/** 0 = a different kind of table. Higher = more alike. */
function likeness(a: TableInfo, b: TableInfo): number {
  const names = new Set(a.columns.map((c) => c.name));
  const shared = b.columns.filter((c) => names.has(c.name)).length;
  const most = Math.max(a.columns.length, b.columns.length);
  if (shared < 2 || shared / most < 0.8) return 0;
  return shared / most + (family(a.name) === family(b.name) ? 1 : 0) + (sheetOf(a) && family(sheetOf(a).toLowerCase()) === family(sheetOf(b).toLowerCase()) ? 1 : 0);
}

const isNumber = (c: ColumnInfo) => /^(TINYINT|SMALLINT|INTEGER|BIGINT|HUGEINT|U\w*INT\w*|FLOAT|DOUBLE|DECIMAL.*)$/i.test(c.type);

/** One text per row, the same for the same details, even when one file writes "WEST" or 10.0 and the other "West" or 10. */
function rowKey(a: TableInfo, b: TableInfo): string {
  const parts = a.columns.flatMap((c) => {
    const d = b.columns.find((x) => x.name === c.name);
    if (!d) return [];
    const col = quoteIdent(c.name);
    return [`coalesce(${isNumber(c) && isNumber(d) ? `CAST(CAST(${col} AS DOUBLE) AS VARCHAR)` : `lower(trim(CAST(${col} AS VARCHAR)))`}, '')`];
  });
  return `concat_ws(chr(31), ${parts.join(", ")})`;
}

/** The rows of `newer` that `older` doesn't have. A row that is there twice in the new file and once in the old one counts once. */
const freshRows = (older: TableInfo, newer: TableInfo) => {
  const key = rowKey(older, newer);
  return `WITH had AS (SELECT ${key} AS k, count(*) AS n FROM ${quoteIdent(older.name)} GROUP BY 1),
    got AS (SELECT *, rowid AS row__, ${key} AS key__ FROM ${quoteIdent(newer.name)}),
    numbered AS (SELECT *, row_number() OVER (PARTITION BY key__ ORDER BY row__) AS copy__ FROM got)
    SELECT numbered.* FROM numbered LEFT JOIN had ON had.k = key__ WHERE copy__ > coalesce(had.n, 0)`;
};

/** Finds, for each table just uploaded, the table it continues. */
export async function findOlder(added: TableInfo[], before: TableInfo[]): Promise<MonthlyMatch[]> {
  const free = before.filter(isUpload);
  const out: MonthlyMatch[] = [];
  for (const newer of added.filter(isUpload)) {
    let best: TableInfo | null = null;
    let top = 0;
    for (const t of free) {
      const score = likeness(t, newer);
      if (score > top) [best, top] = [t, score];
    }
    if (!best) continue;
    free.splice(free.indexOf(best), 1); // two sheets of one file never go into the same table
    const older = best;
    const fresh = Number((await runQuery(`SELECT count(*) AS n FROM (${freshRows(older, newer)})`)).rows[0].n);
    const already = newer.rowCount - fresh;
    const only = (a: TableInfo, b: TableInfo) => a.columns.filter((c) => !b.columns.some((d) => d.name === c.name)).map((c) => c.name);
    out.push({
      older: older.name,
      newer: newer.name,
      newRows: newer.rowCount,
      already,
      onlyOlder: only(older, newer),
      onlyNewer: only(newer, older),
      // A file that repeats most of the older rows is a newer version of it, not the next month.
      choice: already >= Math.min(older.rowCount, newer.rowCount) / 2 ? "replace" : "add",
    });
  }
  return out;
}

const fileName = (t: TableInfo) => t.source.split(" › ")[0];

/** IDs that were on several rows and that the person already said are right, so they aren't asked again. */
async function agreedIds(t: TableInfo): Promise<(column: string) => Promise<Map<string, number>>> {
  const open = new Map((t.quality?.issues ?? []).filter((i) => i.kind === "duplicate_ids").map((i) => [i.column, new Set(i.rows.map((r) => r.value.trim().toLowerCase()))]));
  return async (column) => {
    if (!t.columns.some((c) => c.name === column)) return new Map();
    const r = await runQuery(`SELECT lower(trim(CAST(${quoteIdent(column)} AS VARCHAR))) AS k, count(*) AS n FROM ${quoteIdent(t.name)} GROUP BY 1 HAVING count(*) > 1 AND k IS NOT NULL`);
    return new Map(r.rows.map((x) => [String(x.k), Number(x.n)] as const).filter(([k]) => !open.get(column)?.has(k)));
  };
}

/** Adds the new file's rows to the older table, then cleans the two together (same spellings, repeated IDs to confirm). */
export async function addMonth(older: TableInfo, newer: TableInfo): Promise<TableInfo> {
  const idColumns = newer.columns.map((c) => c.name);
  const agreed = new Map<string, Map<string, number>>();
  const lookUp = await agreedIds(older);
  for (const c of idColumns) if (/(^|_)(id|no|code|number)(_|$)/.test(c)) agreed.set(c, await lookUp(c));

  const name = quoteIdent(older.name);
  const both = quoteIdent(`${older.name}__both`);
  // UNION ALL BY NAME lines the columns up and picks a type that fits both (whole numbers + decimals → decimals).
  await execute(
    `CREATE OR REPLACE TABLE ${both} AS SELECT * FROM ${name} UNION ALL BY NAME SELECT * EXCLUDE (row__, key__, copy__) FROM (${freshRows(older, newer)} ORDER BY row__)`,
  );
  await execute(`DROP TABLE ${name}`);
  await execute(`ALTER TABLE ${both} RENAME TO ${name}`);
  const [count, desc] = [await runQuery(`SELECT count(*) AS n FROM ${name}`), await runQuery(`DESCRIBE ${name}`)];

  const file = fileName(newer);
  const sum = (key: "rowsIn" | "emptyRowsRemoved" | "emptyColumnsRemoved" | "duplicateRowsRemoved" | "numbersFixed" | "datesFixed" | "blanksStandardized" | "totalRowsRemoved" | "spellingsUnified") =>
    (older.cleaning[key] ?? 0) + (newer.cleaning[key] ?? 0);
  const renamed = [...older.cleaning.renamedColumns, ...newer.cleaning.renamedColumns.filter((r) => !older.cleaning.renamedColumns.some((o) => o.to === r.to))];
  const fixedBefore = [...(older.quality?.fixed ?? []), ...(newer.quality?.fixed ?? []).map((f) => ({ ...f, title: `${f.title} (${file})` }))];
  let t = await cleanAgain({
    ...older,
    rowCount: Number(count.rows[0].n),
    columns: desc.rows.map((r) => ({ name: String(r.column_name), type: String(r.column_type) })),
    quality: undefined,
    cleaning: {
      ...older.cleaning,
      rowsIn: sum("rowsIn"),
      emptyRowsRemoved: sum("emptyRowsRemoved"),
      emptyColumnsRemoved: sum("emptyColumnsRemoved"),
      duplicateRowsRemoved: sum("duplicateRowsRemoved"),
      numbersFixed: sum("numbersFixed"),
      datesFixed: sum("datesFixed"),
      blanksStandardized: sum("blanksStandardized"),
      totalRowsRemoved: sum("totalRowsRemoved"),
      spellingsUnified: sum("spellingsUnified"),
      renamedColumns: renamed,
    },
  });
  for (const issue of t.quality?.issues.filter((i) => i.kind === "duplicate_ids") ?? []) {
    const ok = agreed.get(issue.column ?? "");
    const rows = problemGroups(issue).filter((g) => g.length && ok?.get(g[0].value.trim().toLowerCase()) === g.length).flat();
    if (rows.length) t = keepRows(t, t.quality!.issues.find((i) => i.kind === issue.kind && i.column === issue.column)!, rows);
  }
  await dropTable(newer.name);
  return {
    ...t,
    addedFiles: [...new Set([...(older.addedFiles ?? []), file, ...(newer.addedFiles ?? [])])].filter((f) => f !== fileName(older)),
    quality: t.quality && { ...t.quality, fixed: [...fixedBefore, ...(t.quality.fixed ?? [])], fileRowNumbers: false },
  };
}

/** The new file takes the older table's place, under the older name. */
export async function replaceMonth(older: TableInfo, newer: TableInfo): Promise<TableInfo> {
  await dropTable(older.name);
  await execute(`ALTER TABLE ${quoteIdent(newer.name)} RENAME TO ${quoteIdent(older.name)}`);
  return { ...newer, name: older.name };
}
