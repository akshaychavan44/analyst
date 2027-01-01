/**
 * Answer test set. Run after every update:
 *   npm run test:answers            checks the app's safety + number checks on 20 known questions (no AI, free)
 *   npm run test:answers -- --live  also asks the real AI each question (needs GOOGLE_GENERATIVE_AI_API_KEY)
 * Exits with an error if anything fails, so it can also run in CI.
 */
import path from "node:path";
import { DuckDBInstance, type DuckDBConnection } from "@duckdb/node-api";
import { checkAnswer, missingTables, preflight, type TableShape } from "../src/lib/data/answer-check";
import { buildExplainInput, EXPLAIN_MAX_ROWS } from "../src/lib/data/explain";
import { buildExplainPrompt, explainRequestSchema } from "../src/lib/explain-core";
import { chartNote, resolveChart, wantedChart, withoutChartClaims } from "../src/lib/charts/resolve";
import { askRequestSchema, buildPrompt } from "../src/lib/ask-core";
import { stripSemicolon } from "../src/lib/data/sql-guard";
import type { Cell, QueryResult } from "../src/lib/data/types";
import { CASES, TRAPS, type Expect } from "../tests/answers/cases";

const DIR = path.join(__dirname, "..", "tests", "answers");
const TABLES = ["sales", "customers", "managers"];

async function setup(): Promise<{ conn: DuckDBConnection; tables: TableShape[] }> {
  const db = await DuckDBInstance.create(":memory:");
  const conn = await db.connect();
  for (const t of TABLES) {
    const file = path.join(DIR, `${t}.csv`).replace(/'/g, "''");
    await conn.run(`CREATE TABLE ${t} AS SELECT * FROM read_csv_auto('${file}', header = true)`);
  }
  await conn.run("SET enable_external_access = false");
  const tables: TableShape[] = [];
  for (const t of TABLES) {
    const r = await conn.runAndReadAll(`DESCRIBE ${t}`);
    tables.push({ name: t, columns: r.getRowObjectsJS().map((c) => ({ name: String(c.column_name), type: String(c.column_type) })) });
  }
  return { conn, tables };
}

function toCell(v: unknown): Cell {
  if (v === null || v === undefined) return null;
  if (typeof v === "bigint") return Number(v);
  if (typeof v === "number" || typeof v === "string" || typeof v === "boolean") return v;
  const n = Number(v);
  return Number.isNaN(n) ? String(v) : n;
}

const runner = (conn: DuckDBConnection) => async (sql: string): Promise<QueryResult> => {
  const r = await conn.runAndReadAll(stripSemicolon(sql));
  const names = r.columnNames();
  const types = r.columnTypes().map(String);
  return {
    columns: names.map((n, i) => ({ name: n, type: types[i] })),
    rows: r.getRowObjectsJS().map((row) => Object.fromEntries(names.map((n) => [n, toCell(row[n])]))),
  };
};

const near = (a: unknown, b: number) => typeof a === "number" && Math.abs(a - b) <= Math.max(0.011, Math.abs(b) * 0.0005);

/** Does the result give the known answer? Column names may differ, so values are matched. */
function matches(result: QueryResult, expect: Expect): string | null {
  if (expect.kind === "rows") return result.rows.length === expect.count ? null : `expected ${expect.count} rows, got ${result.rows.length}`;
  if (expect.kind === "value") {
    const ok = result.rows.length === 1 && Object.values(result.rows[0]).some((v) => near(v, expect.value));
    return ok ? null : `expected ${expect.value}, got ${JSON.stringify(result.rows.slice(0, 2))}`;
  }
  for (const [label, value] of Object.entries(expect.values)) {
    const row = result.rows.find((r) => Object.values(r).some((v) => String(v ?? "").trim().toLowerCase() === label.toLowerCase()));
    if (!row || !Object.values(row).some((v) => near(v, value))) return `expected ${label} = ${value}, got ${JSON.stringify(row ?? "no row")}`;
  }
  return null;
}

async function main() {
  const live = process.argv.includes("--live");
  const { conn, tables } = await setup();
  const run = runner(conn);
  let failures = 0;
  const fail = (msg: string) => {
    failures++;
    console.log(`  ✗ ${msg}`);
  };

  console.log(`\n1) Known questions with correct queries (${CASES.length}): answer must be right and labelled "Checked ✓"`);
  for (const k of CASES) {
    const pre = preflight(k.sql, tables);
    if (pre.blocked) {
      fail(`${k.question}: safety check blocked a correct query: ${pre.blocked}`);
      continue;
    }
    const result = await run(k.sql);
    const wrong = matches(result, k.expect);
    const check = await checkAnswer({ sql: k.sql, result, checks: k.checks, tables, run });
    if (wrong) fail(`${k.question}: ${wrong}`);
    else if (check.status !== "checked") fail(`${k.question}: labelled "Please verify": ${check.reasons.join(" ")}`);
    else console.log(`  ✓ ${k.question}`);
  }

  console.log(`\n2) Wrong-on-purpose queries (${TRAPS.length}): each must be blocked or labelled "Please verify ⚠"`);
  for (const t of TRAPS) {
    const pre = preflight(t.sql, tables);
    if (t.expect === "blocked") {
      if (pre.blocked) console.log(`  ✓ ${t.name}: blocked (${pre.blocked})`);
      else fail(`${t.name}: was not blocked`);
      continue;
    }
    if (pre.blocked) {
      fail(`${t.name}: blocked, but should have run and been flagged`);
      continue;
    }
    const result = await run(t.sql);
    const check = await checkAnswer({ sql: t.sql, result, checks: t.checks, tables, run });
    if (check.status === "verify") console.log(`  ✓ ${t.name}: flagged (${check.reasons[0]})`);
    else fail(`${t.name}: was labelled "Checked ✓"`);
  }

  console.log(`\n3) "Explain this": what the AI is told about a result`);
  const expectThat = (name: string, ok: boolean) => (ok ? console.log(`  ✓ ${name}`) : fail(name));
  for (const k of CASES) {
    const input = buildExplainInput(k.question, k.question, await run(k.sql));
    const parsed = explainRequestSchema.safeParse(input);
    if (!parsed.success) fail(`${k.question}: the server would refuse this result: ${parsed.error.message}`);
  }
  const long: QueryResult = {
    columns: [{ name: "city", type: "VARCHAR" }, { name: "sales", type: "DOUBLE" }],
    rows: Array.from({ length: 120 }, (_, i) => ({ city: `City ${i + 1}`, sales: i === 5 ? null : i + 1 })),
  };
  const input = buildExplainInput("Sales by city", "Sales by city", long);
  expectThat("a long result sends only the first rows", input.rows.length === EXPLAIN_MAX_ROWS && input.rowCount === 120);
  expectThat(
    "facts cover every row, not just the ones sent",
    input.facts[0] === "sales: total 7254, average 60.96, highest 120 (City 120), lowest 1 (City 1), 1 blank",
  );
  expectThat("the prompt says how many rows are shown", buildExplainPrompt(input).includes("first 50 of 120 rows"));
  const tied = buildExplainInput("q", "t", { columns: long.columns, rows: [{ city: "West", sales: 5 }, { city: "East", sales: 5 }] });
  expectThat("a tie names every winner", tied.facts[0].includes("highest 5 (West, East)"));

  console.log(`\n4) Charts people ask for`);
  const asks: [string, ReturnType<typeof wantedChart>][] = [
    ["Give me pie chart", "pie"],
    ["show sales by region as a pie", "pie"],
    ["Change the pie chart to a bar chart", "bar"],
    ["bar chart instead of pie chart", "bar"],
    ["don't show pie chart, give line graph", "line"],
    ["Show a chart of sales", "any"],
    ["Total sales by region", null],
    ["Total sales without a chart", null],
    ["List the chart of accounts", null],
    ["Production line output by month", null],
    ["Apple pie sales by month", null],
    ["क्षेत्र के हिसाब से बिक्री का पाई चार्ट दो", "pie"],
    ["हर महीने की बिक्री का लाइन ग्राफ़ दिखाओ", "line"],
    ["sales ka bar graph dikhao", "bar"],
    ["बिक्री का चार्ट बनाओ", "any"],
    ["पाई चार्ट नहीं, बार चार्ट दो", "bar"],
    ["चार्ट के बिना कुल बिक्री बताओ", null],
    ["इस महीने की कुल बिक्री कितनी है", null],
  ];
  for (const [q, want] of asks) expectThat(`"${q}" asks for: ${want ?? "no chart"}`, wantedChart(q) === want);
  const byMonth = await run(CASES[3].sql);
  const top = await run(`${CASES[3].sql.replace("ORDER BY month", "ORDER BY total_sales DESC")} LIMIT 1`);
  const pie = { type: "pie" as const, x: "month", y: ["total_sales"] };
  const off = { type: "none" as const, x: null, y: [] };
  expectThat("a pie is drawn even if the AI forgot to pick one", resolveChart(off, byMonth, "pie").type === "pie");
  expectThat("no chart is added when nobody asked", resolveChart(off, byMonth).type === "none");
  expectThat("a pie that was drawn needs no note", chartNote("pie", resolveChart(pie, byMonth, "pie"), byMonth) === null);
  expectThat("one row: no chart, and the answer says why", /single row/.test(chartNote("pie", resolveChart(pie, top, "pie"), top) ?? ""));
  const many = { ...long, rows: long.rows.slice(0, 13) };
  const loss = { ...long, rows: [{ city: "A", sales: 5 }, { city: "B", sales: -2 }] };
  for (const [name, r] of [["13 slices", many], ["a negative number", loss]] as const) {
    const shown = resolveChart({ type: "pie", x: "city", y: ["sales"] }, r, "pie");
    expectThat(`a pie with ${name} becomes bars, with a note`, shown.type === "bar" && chartNote("pie", shown, r) !== null);
  }
  expectThat("a claim about a missing chart is removed", withoutChartClaims("November was best. Shown in a pie chart format.") === "November was best.");
  const followUp = askRequestSchema.parse({
    question: "Give me pie chart",
    tables: [{ name: "top_sales_month", rowCount: 1, columns: [], sample: [], keptFrom: "Top Sales Month" }],
    history: [{ question: "Show total sales by month", sql: CASES[3].sql, rowCount: 5, columns: ["month", "total_sales"] }],
  });
  const asked = buildPrompt(followUp);
  expectThat("a follow-up carries the earlier question and SQL", asked.includes("Show total sales by month") && asked.includes(CASES[3].sql));
  expectThat("a kept answer is marked as one", asked.includes("1 rows, kept from an earlier answer: Top Sales Month"));

  const gone = missingTables([CASES[3].sql, `WITH t AS (SELECT * FROM "Global_Superstore") SELECT * FROM t`], [{ name: "sales" }]);
  expectThat("a file that earlier answers used but is gone is noticed", gone.join() === "global_superstore");
  expectThat("the AI is told not to query it", buildPrompt({ ...followUp, missing: gone }).includes("Not loaded any more: global_superstore"));

  if (live) {
    const { askAi } = await import("../src/lib/ask-core");
    console.log(`\n5) Live: the real AI answers each question (${CASES.length})`);
    const payloadTables = await Promise.all(
      tables.map(async (t) => ({
        name: t.name,
        rowCount: Number((await run(`SELECT COUNT(*) AS n FROM ${t.name}`)).rows[0].n),
        columns: t.columns,
        sample: (await run(`SELECT * FROM ${t.name} LIMIT 3`)).rows,
      })),
    );
    let right = 0;
    let labelledOk = 0;
    for (const k of CASES) {
      try {
        let ai = await askAi({ question: k.question, tables: payloadTables });
        let pre = preflight(ai.sql, tables);
        let result: QueryResult | null = null;
        let error = pre.blocked;
        if (!error) result = await run(ai.sql).catch((e) => ((error = String(e.message ?? e)), null));
        if (error) {
          ai = await askAi({ question: k.question, tables: payloadTables, previous: { sql: ai.sql, error } });
          pre = preflight(ai.sql, tables);
          if (pre.blocked) throw new Error(pre.blocked);
          result = await run(ai.sql);
        }
        const check = await checkAnswer({ sql: ai.sql, result: result!, checks: ai.checks, tables, run });
        const wrong = matches(result!, k.expect);
        if (!wrong) right++;
        if ((check.status === "checked") === !wrong) labelledOk++;
        const label = check.status === "checked" ? "Checked ✓" : "Please verify ⚠";
        console.log(`  ${wrong ? "✗" : "✓"} ${k.question} [${label}]${wrong ? `: ${wrong}\n      SQL: ${ai.sql.replace(/\s+/g, " ")}` : ""}`);
        if (wrong && check.status === "checked") failures++; // a wrong answer marked "Checked" is the one thing that must never happen
      } catch (e) {
        console.log(`  ✗ ${k.question}: ${(e as Error).message}`);
      }
      await new Promise((r) => setTimeout(r, 4500)); // stay inside the free Gemini per-minute limit
    }
    console.log(`\n  AI got ${right}/${CASES.length} right; the label was correct for ${labelledOk}/${CASES.length}.`);
  }

  console.log(failures ? `\n${failures} problem(s) found.` : "\nAll answer checks passed.");
  process.exit(failures ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
