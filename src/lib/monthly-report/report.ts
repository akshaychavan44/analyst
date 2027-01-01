import type { Cell, ColumnInfo, QueryResult, TableInfo } from "@/lib/data/types";

/**
 * The monthly report: main numbers, comparison with last month and target, breakdowns and a short summary.
 * Every number and every sentence is worked out here from the tables, without the AI, so it is free and
 * always adds up. `run` is the query engine (DuckDB in the browser, native DuckDB in the test).
 */

type Run = (sql: string) => Promise<QueryResult>;

export interface Breakdown {
  column: string;
  /** "Region", "Customer" */
  label: string;
  /** Where the names are, when the column only holds an ID: customer_id → customers.name */
  names?: { table: string; key: string; name: string };
}

export interface ReportSetup {
  table: string;
  date: string;
  amount: string;
  /** What is added up: "Sales", "Expenses", "Amount". */
  noun: string;
  /** What a row is: "order", "invoice", "entry". */
  row: string;
  currency: string;
  quantity: string | null;
  breakdowns: Breakdown[];
  /** Orders that may not count, e.g. cancelled ones. */
  cancelled: { column: string; values: string[] } | null;
  target: { table: string; month: string; amount: string; by: string | null } | null;
  /** Other tables of the same kind (last year's file): used only for months this table doesn't have. */
  earlier: string[];
  /** Newest first, as "2026-12". */
  months: string[];
}

export interface Amounts {
  amount: number;
  rows: number;
  quantity: number | null;
}

export interface BreakdownRow {
  name: string;
  now: number;
  before: number | null;
  target: number | null;
}

export interface MonthReport {
  setup: ReportSetup;
  month: string;
  source: string;
  now: Amounts;
  /** Last month, or its same days when this month isn't finished. Null when there is no data for it. */
  before: Amounts | null;
  /** "November 2026", or "1 to 18 November 2026" when this month isn't finished. */
  beforeLabel: string;
  /** Last day there is data for, when the month isn't finished. */
  upTo: number | null;
  target: number | null;
  trend: { month: string; amount: number | null; target: number | null }[];
  parts: { breakdown: Breakdown; rows: BreakdownRow[]; others: number }[];
  summary: string[];
  notes: string[];
}

const id = (name: string) => `"${name.replace(/"/g, '""')}"`;
const text = (v: string) => `'${v.replace(/'/g, "''")}'`;
const isNumber = (c: ColumnInfo) => /INT|FLOAT|DOUBLE|DECIMAL|REAL/i.test(c.type);
const isDate = (c: ColumnInfo) => /^(DATE|TIMESTAMP)/i.test(c.type);
const isText = (c: ColumnInfo) => /VARCHAR|UTF8|TEXT/i.test(c.type);
const num = (v: Cell | undefined) => (typeof v === "number" ? v : v == null ? 0 : Number(v) || 0);

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
/** "2026-12" → "December 2026" */
export const monthName = (m: string) => `${MONTHS[Number(m.slice(5)) - 1]} ${m.slice(0, 4)}`;
export const shortMonth = (m: string) => `${MONTHS[Number(m.slice(5)) - 1].slice(0, 3)} ${m.slice(2, 4)}`;
export function monthsBack(m: string, back: number): string {
  const d = new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5)) - 1 - back, 1));
  return d.toISOString().slice(0, 7);
}
const daysIn = (m: string) => new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5)), 0)).getUTCDate();

/** Reads a target's month: "2026-12", a date, "Dec-26", "December 2026" or just "December" (any year). */
export function readMonth(v: Cell): string | null {
  const s = String(v ?? "").trim().toLowerCase();
  let m = /^(\d{4})[-/](\d{1,2})(?:\D|$)/.exec(s);
  if (m && Number(m[2]) >= 1 && Number(m[2]) <= 12) return `${m[1]}-${m[2].padStart(2, "0")}`;
  m = /^(\d{1,2})[-/](\d{4})$/.exec(s);
  if (m && Number(m[1]) >= 1 && Number(m[1]) <= 12) return `${m[2]}-${m[1].padStart(2, "0")}`;
  m = /^([a-z]{3,9})\.?(?:[\s\-/',]*(\d{4}|\d{2}))?$/.exec(s);
  const at = m ? MONTHS.findIndex((x) => x.toLowerCase().startsWith(m![1]) || (m![1] === "sept" && x === "September")) : -1;
  if (!m || at < 0) return null;
  return `${m[2] ? (m[2].length === 2 ? `20${m[2]}` : m[2]) : "*"}-${String(at + 1).padStart(2, "0")}`;
}

const TARGET = /(^|_)(target|budget|goal|quota|plan(ned)?)s?(_|$)/;
const AMOUNTS = [/^(net_|total_|grand_)?(amount|sales|revenue|turnover)(_|$)/, /(amount|sales|revenue|turnover|expense)/, /^(net_|grand_)?(total|value)(_|$)/, /(cost|spend|paid|total|value|salary)/];
const NOT_AMOUNT = /(^|_)(id|no|code|number|phone|pin|pincode|year|month|day|days|qty|quantity|units|rate|price|mrp|pct|percent|age|gst|tax|discount)(_|$)/;
const DATES = [/(order|invoice|sale|sales|bill|transaction|txn|expense|purchase|payment|booking)_?date|^date(_of_(order|sale|invoice))?$/, /date/, /./];
const NOT_DATE = /(deliver|due|expiry|join|birth|dob|since|ship|dispatch|updated|created|follow)/;
const QUANTITY = /^(total_)?(quantity|qty|units)(_sold)?$/;
const CANCELLED = /cancel|return|refund|reject|void/i;

/** Which breakdowns are worth showing, most useful first. */
const GROUPS: [RegExp, string | null][] = [
  [/^(sales_)?(region|zone|territory|area)$/, null],
  [/^(branch|store|outlet|state|city|location)(_name)?$/, null],
  [/^department$/, null],
  [/^(product_|item_)?category$|^(expense_)?type$|^expense_type$/, null],
  [/^(product|item|sku|service)(_(name|id|code|no))?$/, "Product"],
  [/^(customer|client|party|dealer|buyer|vendor)(_(name|id|code|no))?$/, null],
  [/^(sales_?person|sales_?rep|sales_?man|employee|agent|executive|handled_by|sold_by|owner)(_(name|id|code|no))?$/, "Salesperson"],
  [/^(payment_(mode|method|type)|channel|source)$/, null],
];

const words = (c: string) => {
  const s = c.replace(/_/g, " ").trim();
  return s.charAt(0).toUpperCase() + s.slice(1);
};
const idLike = (c: string) => /(^|_)(id|code|no|number)$/.test(c);

const first = <T,>(list: T[], name: (x: T) => string, patterns: RegExp[], not?: RegExp): T | undefined => {
  const fine = list.filter((x) => !not?.test(name(x)));
  for (const p of patterns) {
    const hit = fine.find((x) => p.test(name(x)));
    if (hit) return hit;
  }
  return undefined;
};

const dateColumns = (t: TableInfo) => t.columns.filter(isDate);
const pickDate = (t: TableInfo) => first(dateColumns(t), (c) => c.name, DATES, NOT_DATE);
const pickAmount = (t: TableInfo) => first(t.columns.filter(isNumber), (c) => c.name, AMOUNTS, NOT_AMOUNT);

/** The columns the person may choose from. */
export const reportColumns = (t: TableInfo) => ({
  dates: dateColumns(t).map((c) => c.name),
  amounts: t.columns.filter((c) => isNumber(c) && !/(^|_)(id|code|phone|pin|pincode|year)(_|$)/.test(c.name)).map((c) => c.name),
});

const isTarget = (t: TableInfo) => TARGET.test(t.name) || t.columns.some((c) => TARGET.test(c.name) && isNumber(c));

/** Tables a monthly report can be made from, the most likely one first. */
export function reportTables(tables: TableInfo[]): TableInfo[] {
  const score = (t: TableInfo) => (/sale|order|invoice|revenue|billing/.test(t.name) ? 2 : 0) + (/^(Answer|Lookup|Appended)/.test(t.source) ? -1 : 0);
  return tables
    .filter((t) => t.rowCount > 0 && pickDate(t) && pickAmount(t) && !(isTarget(t) && t.rowCount < 1000))
    .sort((a, b) => score(b) - score(a) || b.rowCount - a.rowCount);
}

function nounOf(t: TableInfo, amount: string): string {
  const both = `${t.name} ${amount}`;
  if (/expense|spend/.test(both)) return "Expenses";
  if (/purchase/.test(both)) return "Purchases";
  if (/sale|revenue|turnover|order|invoice|billing/.test(both)) return "Sales";
  return words(amount);
}

function currencyOf(t: TableInfo, amount: string): string {
  const head = t.cleaning.renamedColumns.find((r) => r.to === amount)?.from ?? amount;
  if (/₹|\b(rs|inr|rupees?)\b/i.test(head.replace(/_/g, " "))) return "₹";
  return /\$|usd/i.test(head) ? "$" : /€|\beur\b/i.test(head) ? "€" : /£|\bgbp\b/i.test(head) ? "£" : "";
}

/** One line per row with the month, day, amount and the breakdown columns, over this table and the earlier ones. */
function dataSql(s: ReportSetup, tables: TableInfo[], leaveOut: boolean): string {
  const month = (alias = "") => `strftime(${alias}${id(s.date)}, '%Y-%m')`;
  const one = (name: string, done: string[]) => {
    const has = new Set(tables.find((t) => t.name === name)?.columns.map((c) => c.name));
    const pick = (c: string, type: string) => (has.has(c) ? `CAST(${id(c)} AS ${type})` : `CAST(NULL AS ${type})`);
    const where = [
      ...done.map((d) => `${month()} NOT IN (SELECT ${month("x.")} FROM ${id(d)} x WHERE x.${id(s.date)} IS NOT NULL)`),
      ...(leaveOut && s.cancelled && has.has(s.cancelled.column)
        ? [`coalesce(CAST(${id(s.cancelled.column)} AS VARCHAR), '') NOT IN (${s.cancelled.values.map(text).join(", ")})`]
        : []),
    ];
    return `SELECT ${month()} AS m, day(${id(s.date)}) AS d, ${pick(s.amount, "DOUBLE")} AS amount, ${s.quantity ? pick(s.quantity, "DOUBLE") : "CAST(NULL AS DOUBLE)"} AS quantity,
      ${s.cancelled ? pick(s.cancelled.column, "VARCHAR") : "CAST(NULL AS VARCHAR)"} AS status${s.breakdowns.map((b, i) => `, ${pick(b.column, "VARCHAR")} AS g${i}`).join("")}
      FROM ${id(name)}${where.length ? ` WHERE ${where.join(" AND ")}` : ""}`;
  };
  return [s.table, ...s.earlier].map((name, i, all) => one(name, all.slice(0, i))).join("\nUNION ALL\n");
}

/** For a column of IDs, the table that has their names. */
async function findNames(t: TableInfo, column: string, tables: TableInfo[], run: Run): Promise<Breakdown["names"]> {
  for (const other of tables) {
    if (other.name === t.name || other.rowCount > 200_000) continue;
    const name = first(other.columns.filter(isText), (c) => c.name, [/^(full_|customer_|product_|employee_|item_|client_|party_|company_)?name$/, /name/]);
    if (!name) continue;
    for (const key of other.columns.filter((c) => idLike(c.name) && c.name !== name.name)) {
      const k = (c: string) => `lower(trim(CAST(${id(c)} AS VARCHAR)))`;
      const r = await run(`WITH here AS (SELECT DISTINCT ${k(column)} AS k FROM ${id(t.name)} WHERE ${id(column)} IS NOT NULL),
        there AS (SELECT ${k(key.name)} AS k, count(*) AS n FROM ${id(other.name)} WHERE ${id(key.name)} IS NOT NULL GROUP BY 1)
        SELECT (SELECT count(*) FROM here) AS used, (SELECT count(*) FROM here JOIN there USING (k)) AS found, (SELECT coalesce(max(n), 0) FROM there) AS most`);
      const { used, found, most } = r.rows[0];
      if (num(used) > 0 && num(most) === 1 && num(found) / num(used) >= 0.8) return { table: other.name, key: key.name, name: name.name };
    }
  }
  return undefined;
}

/** Works out the whole report setup by itself. The person can change the table, date or amount. */
export async function setupReport(tables: TableInfo[], run: Run, choice: { table?: string; date?: string; amount?: string } = {}): Promise<ReportSetup | null> {
  const options = reportTables(tables);
  const t = options.find((x) => x.name === choice.table) ?? options[0];
  if (!t) return null;
  const date = choice.date ?? pickDate(t)!.name;
  const amount = choice.amount ?? pickAmount(t)!.name;
  const range = async (x: TableInfo) => (await run(`SELECT DISTINCT strftime(${id(date)}, '%Y-%m') AS m FROM ${id(x.name)} WHERE ${id(date)} IS NOT NULL ORDER BY 1 DESC`)).rows.map((r) => String(r.m));
  let months = await range(t);
  // The same kind of file for earlier months (last year's sheet). A table of the same kind with newer months is a better start.
  const alike: { t: TableInfo; months: string[] }[] = [];
  for (const o of options) {
    const names = new Set(o.columns.map((c) => c.name));
    const shared = t.columns.filter((c) => names.has(c.name)).length;
    const fits = (c: string, test: (x: ColumnInfo) => boolean) => o.columns.some((x) => x.name === c && test(x));
    if (o === t || /^(Answer|Lookup|Appended)/.test(o.source) || shared / Math.max(t.columns.length, o.columns.length) < 0.8) continue;
    if (fits(date, isDate) && fits(amount, isNumber)) alike.push({ t: o, months: await range(o) });
  }
  alike.sort((a, b) => (b.months[0] ?? "").localeCompare(a.months[0] ?? ""));
  if (!choice.table && alike[0] && (alike[0].months[0] ?? "") > (months[0] ?? "")) return setupReport(tables, run, { ...choice, table: alike[0].t.name });
  months = [...new Set([...months, ...alike.flatMap((a) => a.months)])].sort().reverse();
  if (!months.length) return null;

  const breakdowns: Breakdown[] = [];
  const counts = t.columns.length ? (await run(`SELECT ${t.columns.map((c, i) => `count(DISTINCT ${id(c.name)}) AS n${i}`).join(", ")} FROM ${id(t.name)}`)).rows[0] : {};
  for (const [pattern, label] of GROUPS) {
    const fits = t.columns.filter((c, i) => pattern.test(c.name) && !isDate(c) && num(counts[`n${i}`]) >= 2 && num(counts[`n${i}`]) < t.rowCount * 0.9);
    // product_name says more than product_code; an ID needs its name from another table.
    const c = fits.find((x) => !idLike(x.name)) ?? fits[0];
    if (!c) continue;
    const names = idLike(c.name) ? await findNames(t, c.name, tables, run) : undefined;
    breakdowns.push({ column: c.name, label: label ?? words(c.name.replace(/_(id|code|no|name)$/, "")), names });
  }

  const status = t.columns.find((c) => isText(c) && /status|state_of|outcome/.test(c.name));
  const values = status
    ? (await run(`SELECT DISTINCT CAST(${id(status.name)} AS VARCHAR) AS v FROM ${id(t.name)} WHERE ${id(status.name)} IS NOT NULL LIMIT 50`)).rows.map((r) => String(r.v)).filter((v) => CANCELLED.test(v))
    : [];

  const orderId = t.columns.find((c) => /^(order|invoice|bill|sale|booking|transaction)_(id|no|number|code)$/.test(c.name))?.name.split("_")[0];
  const setup: ReportSetup = {
    table: t.name,
    date,
    amount,
    noun: nounOf(t, amount),
    row: orderId ? (orderId === "sale" ? "order" : orderId) : "entry",
    currency: currencyOf(t, amount),
    quantity: t.columns.find((c) => isNumber(c) && QUANTITY.test(c.name) && c.name !== amount)?.name ?? null,
    breakdowns,
    cancelled: status && values.length ? { column: status.name, values } : null,
    target: null,
    earlier: alike.map((a) => a.t.name),
    months,
  };
  if (setup.noun === "Sales") setup.target = await findTarget(t, tables, breakdowns, run);
  return setup;
}

async function findTarget(t: TableInfo, tables: TableInfo[], breakdowns: Breakdown[], run: Run): Promise<ReportSetup["target"]> {
  for (const x of tables) {
    if (x.name === t.name || !isTarget(x) || x.rowCount > 20_000) continue;
    const numbers = x.columns.filter((c) => isNumber(c) && !/(^|_)(id|no|code|year|qty|quantity|units|pct)(_|$)/.test(c.name));
    const amount = numbers.find((c) => TARGET.test(c.name)) ?? numbers.find((c) => AMOUNTS.some((p) => p.test(c.name)));
    if (!amount) continue;
    const sample = (await run(`SELECT * FROM ${id(x.name)} LIMIT 200`)).rows;
    const month = x.columns.find((c) => c !== amount && /month|date|period/.test(c.name) && sample.filter((r) => readMonth(r[c.name])).length >= sample.length * 0.9);
    if (!month) continue;
    const by = breakdowns.find((b) => x.columns.some((c) => c.name === b.column && isText(c)))?.column ?? null;
    return { table: x.name, month: month.name, amount: amount.name, by };
  }
  return null;
}

/** ₹12,34,567, $1,234,567 or 12,34,567.5 */
export function money(v: number, currency: string): string {
  const abs = Math.abs(v);
  const s = abs.toLocaleString(currency && currency !== "₹" ? "en-US" : "en-IN", { maximumFractionDigits: abs >= 1000 ? 0 : 2 });
  return `${v < 0 && s !== "0" ? "-" : ""}${currency}${s}`;
}
export const count = (v: number) => v.toLocaleString("en-IN", { maximumFractionDigits: 2 });
/** Change in percent, or null when it would mean nothing (from zero or below). */
export const change = (now: number, before: number | null | undefined) => (before != null && before > 0 ? ((now - before) / before) * 100 : null);
export const percent = (v: number) => `${Math.abs(v) >= 100 ? Math.round(v).toLocaleString("en-IN") : Number(v.toFixed(1))}%`;
export const plural = (word: string, n: number) => (n === 1 ? word : word === "entry" ? "entries" : `${word}s`);
const list = (names: string[]) => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);

const TOP = 8;

export async function buildReport(
  setup: ReportSetup,
  tables: TableInfo[],
  run: Run,
  options: { month?: string; leaveOut?: boolean; today?: string } = {},
): Promise<MonthReport> {
  const month = options.month ?? setup.months[0];
  const leaveOut = Boolean(options.leaveOut && setup.cancelled);
  const last = monthsBack(month, 1);
  const data = `WITH data AS (${dataSql(setup, tables, leaveOut)})`;
  const ask = (sql: string) => run(`${data} ${sql}`).then((r) => r.rows);

  // Is this month finished? Only if the data reaches (about) its last day, given how often there are entries.
  const days = (await ask(`SELECT DISTINCT d FROM data WHERE m = ${text(month)} ORDER BY 1`)).map((r) => num(r.d));
  const gaps = days.map((d, i) => d - (days[i - 1] ?? 0));
  const left = daysIn(month) - (days.at(-1) ?? 0);
  const today = options.today ?? new Date().toISOString().slice(0, 10);
  const running = today.slice(0, 7) === month && left > 0;
  const upTo = days.length && month === setup.months[0] && (running || left > Math.max(3, 2 * Math.max(...gaps))) ? days.at(-1)! : null;
  const inBefore = `m = ${text(last)}${upTo ? ` AND d <= ${upTo}` : ""}`;

  const total = (r: Record<string, Cell> | undefined): Amounts => ({ amount: num(r?.amount), rows: num(r?.n), quantity: r?.quantity == null ? null : num(r.quantity) });
  const sums = "count(*) AS n, sum(amount) AS amount, sum(quantity) AS quantity";
  const [nowRow, beforeRow, lastRow] = await Promise.all([
    ask(`SELECT ${sums} FROM data WHERE m = ${text(month)}`),
    ask(`SELECT ${sums} FROM data WHERE ${inBefore}`),
    ask(`SELECT count(*) AS n FROM data WHERE m = ${text(last)}`),
  ]);
  const now = total(nowRow[0]);
  const before = num(lastRow[0]?.n) ? total(beforeRow[0]) : null;

  // Target per month, and per region for this month.
  const targets = new Map<string, number>();
  const targetBy = new Map<string, number>();
  const norm = (v: Cell) => String(v ?? "").trim().toLowerCase();
  if (setup.target) {
    const { table, month: mc, amount, by } = setup.target;
    for (const r of (await run(`SELECT * FROM ${id(table)}`)).rows) {
      const m = readMonth(r[mc]);
      if (!m || r[amount] == null) continue;
      const own = m.startsWith("*") ? `${month.slice(0, 4)}${m.slice(1)}` : m;
      targets.set(own, (targets.get(own) ?? 0) + num(r[amount]));
      if (by && own === month) targetBy.set(norm(r[by]), (targetBy.get(norm(r[by])) ?? 0) + num(r[amount]));
    }
  }
  const target = targets.get(month) ?? null;

  const span = Array.from({ length: 12 }, (_, i) => monthsBack(month, 11 - i));
  const byMonth = new Map((await ask(`SELECT m, sum(amount) AS amount FROM data WHERE m BETWEEN ${text(span[0])} AND ${text(month)} GROUP BY 1`)).map((r) => [String(r.m), num(r.amount)]));
  const from = span.findIndex((m) => byMonth.has(m));
  const trend = span.slice(Math.max(0, from)).map((m) => ({ month: m, amount: byMonth.get(m) ?? null, target: targets.get(m) ?? null }));

  const parts: MonthReport["parts"] = [];
  for (const [i, b] of setup.breakdowns.entries()) {
    const rows = await ask(`SELECT g${i} AS g, sum(amount) FILTER (WHERE m = ${text(month)}) AS now, sum(amount) FILTER (WHERE ${inBefore}) AS before
      FROM data WHERE m IN (${text(month)}, ${text(last)}) GROUP BY 1`);
    const names = new Map<string, string>();
    if (b.names) {
      const found = (await run(`SELECT CAST(${id(b.names.key)} AS VARCHAR) AS k, CAST(${id(b.names.name)} AS VARCHAR) AS v FROM ${id(b.names.table)} WHERE ${id(b.names.name)} IS NOT NULL`)).rows;
      const times = new Map<string, number>();
      for (const r of found) times.set(norm(r.v), (times.get(norm(r.v)) ?? 0) + 1);
      // Two customers with the same name stay two customers: the ID tells them apart.
      for (const r of found) names.set(norm(r.k), times.get(norm(r.v))! > 1 ? `${r.v} (${r.k})` : String(r.v));
    }
    const hasTarget = setup.target?.by === b.column && targetBy.size > 0;
    const all: BreakdownRow[] = rows
      .map((r) => ({
        name: r.g == null || r.g === "" ? "(blank)" : (names.get(norm(r.g)) ?? String(r.g)),
        now: num(r.now),
        before: before ? num(r.before) : null,
        target: hasTarget ? (targetBy.get(norm(r.g)) ?? null) : null,
      }))
      .filter((r) => r.now !== 0 || (r.before ?? 0) !== 0 || r.target);
    if (hasTarget) {
      for (const [k, v] of targetBy) if (!rows.some((r) => norm(r.g) === k)) all.push({ name: words(k), now: 0, before: before ? 0 : null, target: v });
    }
    all.sort((x, y) => y.now - x.now || x.name.localeCompare(y.name));
    if (all.length < 2) continue;
    const rest = all.length > TOP + 1 ? all.slice(TOP) : [];
    const shown = rest.length ? all.slice(0, TOP) : all;
    const add = (pick: (r: BreakdownRow) => number | null) => rest.reduce((n, r) => n + (pick(r) ?? 0), 0);
    if (rest.length) shown.push({ name: `${rest.length} others`, now: add((r) => r.now), before: before ? add((r) => r.before) : null, target: hasTarget ? add((r) => r.target) : null });
    parts.push({ breakdown: b, rows: shown, others: rest.length });
  }

  const info = tables.find((t) => t.name === setup.table);
  const report: MonthReport = {
    setup,
    month,
    source: [info?.source ?? setup.table, ...(info?.addedFiles ?? [])].join(" + "),
    now,
    before,
    beforeLabel: upTo ? `1 to ${upTo} ${monthName(last)}` : monthName(last),
    upTo,
    target,
    trend,
    parts,
    summary: [],
    notes: [],
  };
  report.summary = summarise(report);
  report.notes = await remarks(report, tables, run, ask, leaveOut);
  return report;
}

/** The short summary, in plain words. */
function summarise(r: MonthReport): string[] {
  const { setup: s, now, before } = r;
  const m = (v: number) => money(v, s.currency);
  const many = /s$/.test(s.noun);
  const what = many ? s.noun : `Total ${s.noun.toLowerCase()}`;
  const were = many ? "were" : "was";
  const when = r.upTo ? `from 1 to ${r.upTo} ${monthName(r.month)}` : `in ${monthName(r.month)}`;
  const out: string[] = [];
  if (!now.rows) return [`There is no data for ${monthName(r.month)}.`];

  let line = `${what} ${when} ${were} ${m(now.amount)} from ${count(now.rows)} ${plural(s.row, now.rows)}`;
  const c = before && change(now.amount, before.amount);
  if (c != null && before) {
    const diff = now.amount - before.amount;
    line += Math.abs(c) < 0.05 ? `, the same as ${r.beforeLabel}` : `, ${diff > 0 ? "up" : "down"} ${percent(Math.abs(c))} (${m(Math.abs(diff))}) from ${r.beforeLabel}`;
  }
  out.push(`${line}.`);

  if (r.target) {
    const reached = (now.amount / r.target) * 100;
    const gap = now.amount - r.target;
    if (r.upTo) out.push(`That is ${percent(reached)} of the full month's target of ${m(r.target)}${gap < 0 ? `, so ${m(-gap)} is still to come` : ""}.`);
    else out.push(gap >= 0 ? `The target of ${m(r.target)} was reached, with ${m(gap)} more (${percent(reached)}).` : `The target was ${m(r.target)}, so it was missed by ${m(-gap)} (${percent(reached)} reached).`);
  }

  const named = (p: MonthReport["parts"][number]) => p.rows.filter((x, i) => x.name !== "(blank)" && !(p.others && i === p.rows.length - 1));
  for (const p of r.parts.slice(0, 1)) {
    const rows = named(p);
    const label = p.breakdown.label.toLowerCase();
    const top = rows[0];
    if (!top || now.amount <= 0 || top.now <= 0) continue;
    let text = `${top.name} was the biggest ${label}, with ${percent((top.now / now.amount) * 100)} of the total (${m(top.now)}).`;
    if (before) {
      const moved = rows.map((x) => ({ name: x.name, by: x.now - (x.before ?? 0) })).sort((a, b) => b.by - a.by);
      const [up, down] = [moved[0], moved.at(-1)!];
      const bits = [up.by > 0 ? `${up.name} grew the most (${m(up.by)} more)` : "", down.by < 0 ? `${down.name} fell the most (${m(-down.by)} less)` : ""].filter(Boolean);
      if (bits.length) text += ` ${bits.join(" and ")}.`;
    }
    out.push(text);
    if (!r.upTo && rows.some((x) => x.target)) {
      const short = rows.filter((x) => x.target && x.now < x.target).map((x) => x.name);
      out.push(short.length ? `${list(short)} did not reach ${short.length > 1 ? "their targets" : "the target"}.` : `Every ${label} reached its target.`);
    }
  }
  const tops = r.parts.slice(1).flatMap((p) => {
    const top = named(p)[0];
    return top && top.now > 0 && /customer|client|party|dealer|product|item|salesperson|employee|department|category|type/i.test(p.breakdown.label) ? [`${p.breakdown.label.toLowerCase()} ${top.name} (${m(top.now)})`] : [];
  });
  if (tops.length) out.push(`Highest: ${list(tops.slice(0, 3))}.`);
  return out;
}

/** What the reader should know about the numbers. */
async function remarks(r: MonthReport, tables: TableInfo[], run: Run, ask: (sql: string) => Promise<Record<string, Cell>[]>, leaveOut: boolean): Promise<string[]> {
  const { setup: s } = r;
  const out: string[] = [];
  if (r.upTo) out.push(`The data for ${monthName(r.month)} goes up to the ${r.upTo}${nth(r.upTo)}, so it is compared with the same days of ${monthName(monthsBack(r.month, 1))}.`);
  else if (!r.before) out.push(`There is no data for ${monthName(monthsBack(r.month, 1))}, so there is nothing to compare with.`);
  if (s.cancelled) {
    const kinds = list(s.cancelled.values.map((v) => v.toLowerCase()));
    if (leaveOut) out.push(`Left out: ${plural(s.row, 2)} marked ${kinds}.`);
    else {
      const [c] = await ask(`SELECT count(*) AS n, sum(amount) AS amount FROM data WHERE m = ${text(r.month)} AND status IN (${s.cancelled.values.map(text).join(", ")})`);
      if (num(c?.n)) out.push(`The total includes ${count(num(c.n))} ${plural(s.row, num(c.n))} marked ${kinds}, worth ${money(num(c.amount), s.currency)}.`);
    }
  }
  const [gap] = await ask(`SELECT count(*) AS n FROM data WHERE m = ${text(r.month)} AND amount IS NULL`);
  if (num(gap?.n)) out.push(`${count(num(gap.n))} ${plural(s.row, num(gap.n))} this month ${num(gap.n) === 1 ? "has" : "have"} no amount, so ${num(gap.n) === 1 ? "it counts" : "they count"} as 0.`);
  const [undated] = (await run(`SELECT count(*) AS n FROM ${id(s.table)} WHERE ${id(s.date)} IS NULL`)).rows;
  if (num(undated?.n)) out.push(`${count(num(undated.n))} ${plural(s.row, num(undated.n))} in the file ${num(undated.n) === 1 ? "has" : "have"} no date, so ${num(undated.n) === 1 ? "it is" : "they are"} in no month.`);
  const other = s.earlier.map((n) => tables.find((t) => t.name === n)).filter((t) => t !== undefined);
  if (other.length && s.earlier.length) {
    const own = new Set((await run(`SELECT DISTINCT strftime(${id(s.date)}, '%Y-%m') AS m FROM ${id(s.table)}`)).rows.map((x) => String(x.m)));
    if (r.trend.some((x) => x.amount !== null && !own.has(x.month))) out.push(`Months that are not in this file come from ${list(other.map((t) => t.source))}.`);
  }
  return out;
}

const nth = (d: number) => (d % 10 === 1 && d !== 11 ? "st" : d % 10 === 2 && d !== 12 ? "nd" : d % 10 === 3 && d !== 13 ? "rd" : "th");
