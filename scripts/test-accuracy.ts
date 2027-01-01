/**
 * Proves the answer key of the 100-question accuracy test (src/lib/accuracy) without the AI: cleans the demo
 * workbook the way the app does, runs a known-good query for each question, and compares with the key.
 * The real test, with the real Gemini, is the "Accuracy test" page in the app (admin only).
 * Run with: npm run test:accuracy
 */
import { findMistake, QUESTIONS, type Expect } from "../src/lib/accuracy/match";
import type { Cell, QueryResult } from "../src/lib/data/types";
import { AGAIN, FIRST_TRY, RIGHT } from "../src/lib/accuracy/result";
import { asksDifference, asksOneNumber, uninvitedFilters } from "../src/lib/data/answer-check";
import { demoTables, toCell } from "./demo-tables";

async function main() {
  const { conn, tables } = await demoTables();

  let failures = 0;
  const fail = (msg: string) => {
    failures++;
    console.log(`  ✗ ${msg}`);
  };
  for (const q of QUESTIONS) {
    const r = await conn.runAndReadAll(q.sql);
    const columns = r.columnNames().map((name) => ({ name, type: "" }));
    const rows = r.getRowObjectsJS().map((row) => Object.fromEntries(columns.map((c) => [c.name, toCell(row[c.name])])));
    const result: QueryResult = { columns, rows };
    const wrong = findMistake(q.expect, result);
    if (wrong) fail(`${q.id}. ${q.question}: ${wrong}`);
    // The same answer with every number changed must be caught, or the test would prove nothing.
    const off: QueryResult = { columns, rows: rows.map((row) => Object.fromEntries(Object.entries(row).map(([k, v]) => [k, typeof v === "number" ? v * 1.02 + 1 : v]))) };
    const hasNumber = q.expect.value !== undefined || q.expect.count !== undefined || q.expect.groups;
    if (hasNumber && !findMistake(q.expect, off)) fail(`${q.id}. ${q.question}: a wrong number was not noticed`);
  }
  const one = (v: Cell): QueryResult => ({ columns: [{ name: "v", type: "" }], rows: [{ v }] });
  const cases: [string, Expect, QueryResult | null, string, boolean][] = [
    ["a month may be written in words", { top: "2026-10" }, one("October 2026"), "", true],
    ["another month is wrong", { top: "2026-10" }, one("2026-09"), "", false],
    ["a percent may be a fraction", { value: 92.61, percent: true }, one(0.9261), "", true],
    ["an answer in words", { value: 18 }, null, "There are 18 products in the list.", true],
    ["a wrong answer in words", { value: 18 }, null, "There are 17 products in the list.", false],
    ["an extra name in a list", { list: ["East"] }, { columns: [{ name: "v", type: "" }], rows: [{ v: "East" }, { v: "West" }] }, "", false],
  ];
  for (const [name, e, result, text, right] of cases) if ((findMistake(e, result, text) === null) !== right) fail(name);

  // An answer in several rows is noticed when one number was asked for, and never when a split or a list was.
  for (const q of QUESTIONS) if ((q.expect.groups || q.expect.top || q.expect.list) && asksOneNumber(q.question)) fail(`${q.id}. ${q.question}: taken for one number`);
  const ones: [string, boolean][] = [
    ["What were total sales from January to March 2026?", true],
    ["Total sales between 15 August 2026 and 15 September 2026, both dates included", true],
    ["how many orders this month", true],
    ["What is the average order amount in 2026?", true],
    ["Show total sales by month", false],
    ["Total sales in 2025 and 2026", false],
    ["Total sales in West and East", false],
    ["Total sales for Jan, Feb, March", false],
    ["month wise total sales", false],
    ["Total monthly sales", false],
    ["Total sales of all regions", false],
    ["How many records per status?", false],
    ["Total sales from January to March as a bar chart", false],
    ["Top 10 customers by revenue", false],
    ["how much is that for West", false],
    ["Find duplicate phone numbers", false],
  ];
  for (const [q, one] of ones) if (asksOneNumber(q) !== one) fail(`"${q}" asks for ${one ? "one number" : "more than one number"}`);
  for (const q of QUESTIONS) if (!q.expect.either_sign && asksDifference(q.question)) fail(`${q.id}. ${q.question}: taken for a difference`);
  for (const [q, one] of [
    ["What is the difference in sales between December 2026 and December 2025?", true],
    ["difference between West and East sales", true],
    ["Difference between sales and target by region", false],
    ["Show the difference between order date and delivery date", false],
  ] as const) if (asksDifference(q) !== one) fail(`"${q}" ${one ? "asks" : "does not ask"} for one difference`);

  // A condition nobody asked for is noticed, and the ones the questions do ask for are left alone.
  for (const q of QUESTIONS) for (const f of uninvitedFilters(q.question, q.sql, tables)) fail(`${q.id}. ${q.question}: "${f.column}" = "${f.value}" taken for a condition nobody asked for`);
  const filters: [string, string, number][] = [
    ["totl sals in oct 26", `SELECT round(sum("amount"), 2) AS total_sales FROM "s" WHERE strftime("order_date", '%Y-%m') = '2026-10' AND lower("order_status") = 'delivered'`, 1],
    ["total sales in 2026", "SELECT sum(amount) FROM s WHERE order_status <> 'Cancelled'", 1],
    ["total sales in 2026", "SELECT sum(amount) FROM s WHERE lower(trim(order_status)) NOT IN ('cancelled', 'returned')", 1],
    ["total sales in 2026", "SELECT sum(amount) FROM s WHERE order_status ILIKE '%deliver%'", 1],
    ["sales of cancled orders", "SELECT sum(amount) FROM s WHERE lower(order_status) = 'cancelled'", 0],
    ["sales excluding cancelled and returned", "SELECT sum(amount) FROM s WHERE order_status NOT IN ('Cancelled', 'Returned')", 0],
    ["total sales in wst", "SELECT sum(amount) FROM s WHERE lower(region) = lower('West')", 0],
    ["customers in Bangalore", "SELECT count(*) FROM s WHERE city = 'Bengaluru'", 0],
    ["मुंबई की कुल बिक्री", "SELECT sum(amount) FROM s WHERE city = 'Mumbai'", 0],
    ["what percent of orders are bad", "SELECT 100.0 * sum(CASE WHEN order_status = 'Cancelled' THEN 1 ELSE 0 END) / count(*) FROM s", 0],
    ["sales in October", "SELECT sum(amount) FROM s WHERE month = 'October' AND order_id = 'S26-0421'", 0],
  ];
  const shape = [{ name: "s", columns: ["order_status", "region", "city", "month", "order_id"].map((name) => ({ name, type: "VARCHAR" })) }];
  for (const [q, sql, n] of filters) if (uninvitedFilters(q, sql, shape).length !== n) fail(`"${q}": ${n ? "a condition nobody asked for was not noticed" : "a wanted condition was taken for one nobody asked for"}`);

  // The published result on /proof must add up.
  if (RIGHT !== FIRST_TRY + AGAIN.length || RIGHT > QUESTIONS.length || AGAIN.some((a) => !QUESTIONS.some((q) => q.id === a.id))) fail("the published test result does not add up");

  const shown = QUESTIONS.filter((q) => q.expect.value !== undefined && !asksOneNumber(q.question));
  if (process.argv.includes("--list")) console.log(`One number, not recognised:\n${shown.map((q) => `  ${q.id}. ${q.question}`).join("\n")}`);

  if (QUESTIONS.length !== 100) fail(`there are ${QUESTIONS.length} questions`);
  console.log(failures ? `\n${failures} problem(s) with the accuracy test.` : "All 100 accuracy answers match the demo file.");
  process.exit(failures ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
