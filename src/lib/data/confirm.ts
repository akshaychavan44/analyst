"use client";

import { execute, quoteIdent, runQuery } from "./duckdb";
import { isNote, toConfirm, type IssueRow, type QualityIssue } from "./quality";
import type { TableInfo } from "./types";

/**
 * The person's answers to "to confirm" problems: the rows are right as they are, one row goes, or a value is
 * corrected. Each returns the table's new details; the change itself is made in the browser's database.
 */

/** A column's heading as it was in the file ("Order ID"), not the short name used for questions (order_id). */
export const heading = (t: TableInfo, column: string) =>
  t.cleaning.renamedColumns.find((r) => r.to === column && r.from !== "(blank)")?.from ?? column;

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** The rows of a problem that belong together: one group per repeated ID, otherwise all rows in one group. */
export function problemGroups(issue: QualityIssue): IssueRow[][] {
  if (issue.kind !== "duplicate_ids") return [issue.rows];
  const groups = new Map<string, IssueRow[]>();
  for (const r of issue.rows) {
    const key = r.value.trim().toLowerCase();
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  return [...groups.values()];
}

/** How many separate things need an answer. */
export const confirmCount = (t: TableInfo) => toConfirm(t.quality).reduce((n, i) => n + Math.max(1, problemGroups(i).length), 0);

const text = (v: string) => `'${v.replace(/'/g, "''")}'`;
const hasValue = (column: string, v: string) => {
  const col = quoteIdent(column);
  return `(lower(trim(CAST(${col} AS VARCHAR))) = lower(trim(${text(v)})) OR TRY_CAST(${col} AS DOUBLE) = TRY_CAST(${text(v)} AS DOUBLE))`;
};

/** Finds a problem row in the table: rows with the same value are in the same order here and there. */
async function findRow(t: TableInfo, issue: QualityIssue, row: IssueRow): Promise<number> {
  const found = await runQuery(`SELECT rowid AS r FROM ${quoteIdent(t.name)} WHERE ${hasValue(issue.column!, row.value)} ORDER BY rowid`);
  const listed = issue.rows.filter((r) => same(r.value, row.value)).sort((a, b) => a.row - b.row);
  const at = listed.indexOf(row);
  if (at < 0 || found.rows.length !== listed.length) throw new Error("This row could not be found any more. Upload the file again, then try once more.");
  return Number(found.rows[at].r);
}

/** The table's details once some problem rows are answered. */
function answered(t: TableInfo, issue: QualityIssue, done: IssueRow[], change?: { removed: boolean; now: string; title: string }): TableInfo {
  const q = t.quality!;
  const gone = new Set(done);
  let left = issue.rows.filter((r) => !gone.has(r));
  // An ID that is now on one row only is no longer a problem.
  if (issue.kind === "duplicate_ids") left = left.filter((r) => left.some((o) => o !== r && same(o.value, r.value)));
  const removed = change?.removed ? new Set(done.map((r) => r.row)) : new Set<number>();
  const issues = q.issues
    .map((i) => {
      const rows = i === issue ? left : i.rows.filter((r) => !removed.has(r.row));
      return { ...i, rows, count: i.count - (i.rows.length - rows.length) };
    })
    .filter((i) => i.count > 0 && i.rows.length > 0);
  const rowCount = t.rowCount - removed.size;
  const open = new Set(issues.filter((i) => !isNote(i)).flatMap((i) => i.rows.map((r) => r.row)));
  const fixed = change
    ? [
        ...(q.fixed ?? []),
        {
          ...issue,
          severity: "medium" as const,
          title: change.title,
          advice: "You made this change.",
          count: done.length,
          rows: done.map((r) => ({ ...r, now: change.now, note: "Changed by you" })),
        },
      ]
    : q.fixed;
  return {
    ...t,
    rowCount,
    quality: {
      ...q,
      issues,
      fixed,
      rowsChecked: rowCount,
      affectedRows: open.size,
      score: rowCount ? Math.floor(((rowCount - open.size) / rowCount) * 100) : 100,
    },
  };
}

/** "These are right": nothing changes, and it isn't asked again for this table. */
export const keepRows = (t: TableInfo, issue: QualityIssue, rows: IssueRow[]): TableInfo => answered(t, issue, rows);

/** "All of it is right": every open question of this table is answered at once. */
export function keepAll(t: TableInfo): TableInfo {
  const q = t.quality!;
  return { ...t, quality: { ...q, issues: q.issues.filter(isNote), affectedRows: 0, score: 100 } };
}

export async function removeRow(t: TableInfo, issue: QualityIssue, row: IssueRow): Promise<TableInfo> {
  const id = await findRow(t, issue, row);
  await execute(`DELETE FROM ${quoteIdent(t.name)} WHERE rowid = ${id}`);
  return answered(t, issue, [row], { removed: true, now: "(row removed)", title: `1 row removed by you (${heading(t, issue.column!)} ${row.value})` });
}

export async function changeValue(t: TableInfo, issue: QualityIssue, row: IssueRow, value: string): Promise<TableInfo> {
  const column = issue.column!;
  const v = value.trim();
  if (!v) throw new Error("Type the right value first.");
  if (same(v, row.value)) throw new Error("That is the same value as before.");
  const table = quoteIdent(t.name);
  if (issue.kind === "duplicate_ids") {
    const used = await runQuery(`SELECT count(*) AS n FROM ${table} WHERE ${hasValue(column, v)}`);
    if (Number(used.rows[0].n) > 0) throw new Error(`${v} is already used on another row. Type a different one.`);
  }
  const id = await findRow(t, issue, row);
  const type = t.columns.find((c) => c.name === column)?.type ?? "VARCHAR";
  try {
    await execute(`UPDATE ${table} SET ${quoteIdent(column)} = CAST(${text(v)} AS ${type}) WHERE rowid = ${id}`);
  } catch {
    throw new Error(`“${v}” doesn't fit here: this column holds ${/^(DATE|TIMESTAMP)/i.test(type) ? "dates, like 2026-05-31" : "numbers"}.`);
  }
  return answered(t, issue, [row], { removed: false, now: v, title: `1 value changed by you in “${column}”` });
}
