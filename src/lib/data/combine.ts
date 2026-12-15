"use client";

import { toIdentifier, uniqueName } from "./clean";
import { execute, quoteIdent, runQuery } from "./duckdb";
import { checkTable } from "./load";
import { checkReadOnly } from "./sql-guard";
import type { TableInfo } from "./types";

/**
 * Combining data from several files / departments, all inside the browser:
 *  - append: stack tables with the same kind of columns (e.g. each branch's sales sheet)
 *  - lookup: bring columns from one table into another by a matching key (like VLOOKUP / XLOOKUP)
 */

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
/** Same value whatever the case, spaces or number formatting: " C-01 " matches "c-01", 101 matches "101". */
const keyExpr = (alias: string, col: string) => `lower(trim(CAST(${alias}.${quoteIdent(col)} AS VARCHAR)))`;

async function describe(name: string, source: string, taken: Set<string>): Promise<TableInfo> {
  const [desc, count] = await Promise.all([
    runQuery(`DESCRIBE ${quoteIdent(name)}`),
    runQuery(`SELECT count(*) AS n FROM ${quoteIdent(name)}`),
  ]);
  taken.add(name);
  const info: TableInfo = {
    name,
    source,
    rowCount: Number(count.rows[0]?.n ?? 0),
    columns: desc.rows.map((r) => ({ name: String(r.column_name), type: String(r.column_type) })),
    cleaning: {
      rowsIn: 0,
      rowsOut: 0,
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

export interface AppendSummary {
  table: TableInfo;
  /** Columns that only some of the tables have (left blank for the others). */
  partialColumns: { column: string; missingIn: string[] }[];
}

/** Stacks tables one under the other, matching columns by name, and adds a source_table column. */
export async function appendTables(names: string[], tables: TableInfo[], newName: string, taken: Set<string>): Promise<AppendSummary> {
  if (names.length < 2) throw new Error("Pick at least two tables to append.");
  const picked = names.map((n) => tables.find((t) => t.name === n)!).filter(Boolean);
  const name = uniqueName(toIdentifier(newName || "combined", "combined"), taken);
  const parts = picked.map((t) => `SELECT '${t.name.replace(/'/g, "''")}' AS source_table, * FROM ${quoteIdent(t.name)}`);
  await execute(`CREATE TABLE ${quoteIdent(name)} AS ${parts.join(" UNION ALL BY NAME ")}`);

  const all = new Set(picked.flatMap((t) => t.columns.map((c) => c.name)));
  const partialColumns = [...all]
    .map((column) => ({ column, missingIn: picked.filter((t) => !t.columns.some((c) => c.name === column)).map((t) => t.name) }))
    .filter((p) => p.missingIn.length > 0);
  const table = await describe(name, `Appended: ${picked.map((t) => t.name).join(" + ")}`, taken);
  return { table, partialColumns };
}

export interface LookupOptions {
  base: string;
  baseKey: string;
  lookup: string;
  lookupKey: string;
  /** Columns to bring over from the lookup table. */
  bring: string[];
  /** "all" keeps every base row (VLOOKUP); "matched" keeps only rows found in both. */
  keep: "all" | "matched";
  newName: string;
}

export interface LookupSummary {
  table: TableInfo;
  matched: number;
  notFound: number;
  /** Keys that appear more than once in the lookup table (the first one was used, like XLOOKUP). */
  repeatedKeys: number;
  notFoundSample: string[];
}

/** Looks up each base row's key in another table and brings back the chosen columns. */
export async function lookupJoin(o: LookupOptions, tables: TableInfo[], taken: Set<string>): Promise<LookupSummary> {
  const base = tables.find((t) => t.name === o.base);
  const look = tables.find((t) => t.name === o.lookup);
  if (!base || !look) throw new Error("Pick both tables.");
  if (!o.bring.length) throw new Error("Pick at least one column to bring over.");
  const baseCols = new Set(base.columns.map((c) => c.name));
  const select = o.bring.map((c) => {
    const alias = baseCols.has(c) ? `${look.name}_${c}` : c;
    return `l.${quoteIdent(c)} AS ${quoteIdent(alias)}`;
  });
  const name = uniqueName(toIdentifier(o.newName || `${base.name}_with_${look.name}`, "combined"), taken);
  // Each key is used once (its first row), so rows are never doubled, same as XLOOKUP.
  const lookupCte = `l AS (SELECT * FROM ${quoteIdent(look.name)} AS x WHERE ${keyExpr("x", o.lookupKey)} IS NOT NULL
    QUALIFY row_number() OVER (PARTITION BY ${keyExpr("x", o.lookupKey)}) = 1)`;
  const join = o.keep === "all" ? "LEFT JOIN" : "JOIN";
  await execute(
    `CREATE TABLE ${quoteIdent(name)} AS WITH ${lookupCte}
     SELECT b.*, ${select.join(", ")} FROM ${quoteIdent(base.name)} AS b ${join} l ON ${keyExpr("b", o.baseKey)} = ${keyExpr("l", o.lookupKey)}`,
  );

  const stats = await runQuery(`WITH ${lookupCte}
    SELECT count(*) FILTER (WHERE l.${quoteIdent(o.lookupKey)} IS NOT NULL) AS matched,
           count(*) FILTER (WHERE l.${quoteIdent(o.lookupKey)} IS NULL) AS not_found
    FROM ${quoteIdent(base.name)} AS b LEFT JOIN l ON ${keyExpr("b", o.baseKey)} = ${keyExpr("l", o.lookupKey)}`);
  const repeated = await runQuery(`SELECT count(*) AS n FROM (SELECT ${keyExpr("x", o.lookupKey)} AS k FROM ${quoteIdent(look.name)} AS x
    WHERE k IS NOT NULL GROUP BY k HAVING count(*) > 1)`);
  const missing = await runQuery(`WITH ${lookupCte}
    SELECT DISTINCT CAST(b.${quoteIdent(o.baseKey)} AS VARCHAR) AS k FROM ${quoteIdent(base.name)} AS b
    LEFT JOIN l ON ${keyExpr("b", o.baseKey)} = ${keyExpr("l", o.lookupKey)}
    WHERE l.${quoteIdent(o.lookupKey)} IS NULL LIMIT 10`);

  const table = await describe(
    name,
    `Lookup: ${base.name}.${o.baseKey} → ${look.name}.${o.lookupKey}`,
    taken,
  );
  return {
    table,
    matched: Number(stats.rows[0]?.matched ?? 0),
    notFound: Number(stats.rows[0]?.not_found ?? 0),
    repeatedKeys: Number(repeated.rows[0]?.n ?? 0),
    notFoundSample: missing.rows.map((r) => (r.k === null ? "(blank)" : String(r.k))),
  };
}

/** Saves a question's answer (any SELECT) as a new table, so it can be used like an uploaded file. */
export async function tableFromQuery(sql: string, title: string, taken: Set<string>): Promise<TableInfo> {
  const blocked = checkReadOnly(sql);
  if (blocked) throw new Error(blocked);
  const name = uniqueName(toIdentifier(title || "result", "result"), taken);
  await execute(`CREATE TABLE ${quoteIdent(name)} AS ${sql.trim().replace(/;\s*$/, "")}`);
  return describe(name, `Answer: ${title}`, taken);
}

/**
 * Guesses which columns link two tables: same name first, then ID-like columns
 * whose names look alike (cust_id ↔ customer_id), then columns that share the most values.
 */
export async function suggestKeys(a: TableInfo, b: TableInfo): Promise<{ aKey: string; bKey: string } | null> {
  const idLike = (c: string) => /(^|_)(id|code|no|number|key|emp|customer|cust|employee|sku|item|account)(_|$)/.test(c);
  const same = a.columns.find((c) => b.columns.some((d) => d.name === c.name) && idLike(c.name));
  if (same) return { aKey: same.name, bKey: same.name };
  // cust_id ↔ customer_id, emp_code ↔ employee_code: compare the name without the id/code/no part.
  const core = (c: string) => norm(c.replace(/(^|_)(id|code|no|number|key)(_|$)/g, "_"));
  for (const c of a.columns) {
    if (!idLike(c.name) || !core(c.name)) continue;
    const d = b.columns.find((x) => {
      const p = core(x.name);
      const q = core(c.name);
      return idLike(x.name) && p.length > 1 && q.length > 1 && (p.startsWith(q) || q.startsWith(p));
    });
    if (d) return { aKey: c.name, bKey: d.name };
  }
  const anySame = a.columns.find((c) => b.columns.some((d) => d.name === c.name));
  if (anySame) return { aKey: anySame.name, bKey: anySame.name };
  // Last resort: the pair of text-ish columns that share the most distinct values (sampled).
  let best: { aKey: string; bKey: string; n: number } | null = null;
  for (const c of a.columns.slice(0, 12)) {
    for (const d of b.columns.slice(0, 12)) {
      try {
        const r = await runQuery(`SELECT count(*) AS n FROM
          (SELECT DISTINCT ${keyExpr("x", c.name)} AS k FROM (SELECT * FROM ${quoteIdent(a.name)} LIMIT 2000) x) p
          JOIN (SELECT DISTINCT ${keyExpr("y", d.name)} AS k FROM (SELECT * FROM ${quoteIdent(b.name)} LIMIT 2000) y) q USING (k)
          WHERE k IS NOT NULL AND length(k) > 1`);
        const n = Number(r.rows[0]?.n ?? 0);
        if (n > 0 && (!best || n > best.n)) best = { aKey: c.name, bKey: d.name, n };
      } catch {
        /* skip */
      }
    }
  }
  return best && { aKey: best.aKey, bKey: best.bKey };
}

/** Pairs of columns that likely link tables, sent to the AI so plain-English questions can join files. */
export function linkHints(tables: TableInfo[]): string[] {
  const hints: string[] = [];
  for (let i = 0; i < tables.length; i++) {
    for (let j = i + 1; j < tables.length; j++) {
      const a = tables[i];
      const b = tables[j];
      const shared = a.columns.filter((c) => b.columns.some((d) => d.name === c.name)).map((c) => c.name);
      if (shared.length && shared.length >= Math.min(a.columns.length, b.columns.length) * 0.8) {
        hints.push(`"${a.name}" and "${b.name}" have the same columns: likely the same data from different files/departments (stack them with UNION ALL BY NAME).`);
      } else if (shared.length) {
        hints.push(`"${a.name}" and "${b.name}" share column(s) ${shared.map((s) => `"${s}"`).join(", ")}: likely join keys.`);
      }
    }
  }
  return hints.slice(0, 20);
}
