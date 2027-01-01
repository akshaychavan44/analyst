/**
 * Checks the monthly report against numbers worked out separately (with pandas) from the demo workbook, and
 * that every breakdown adds up to the month's total. Run with: npm run test:report
 */
import { monthPdf } from "../src/lib/monthly-report/pdf";
import { buildReport, readMonth, setupReport, type MonthReport } from "../src/lib/monthly-report/report";
import type { QueryResult, TableInfo } from "../src/lib/data/types";
import { demoTables, toCell } from "./demo-tables";

async function main() {
  const { conn, tables } = await demoTables();
  const run = async (sql: string): Promise<QueryResult> => {
    const r = await conn.runAndReadAll(sql);
    const columns = r.columnNames().map((name) => ({ name, type: "" }));
    return { columns, rows: r.getRowObjectsJS().map((row) => Object.fromEntries(columns.map((c) => [c.name, toCell(row[c.name])]))) };
  };
  let failures = 0;
  const same = (what: string, got: unknown, want: unknown) => {
    const close = typeof got === "number" && typeof want === "number" ? Math.abs(got - want) < 0.01 : JSON.stringify(got) === JSON.stringify(want);
    if (close) return;
    failures++;
    console.log(`  ✗ ${what}: got ${JSON.stringify(got)}, expected ${JSON.stringify(want)}`);
  };
  const part = (r: MonthReport, label: string) => r.parts.find((p) => p.breakdown.label === label)?.rows ?? [];

  const setup = (await setupReport(tables, run))!;
  same("table picked", setup.table, "demo_traders_sales_2026");
  const dec = await buildReport(setup, tables, run, { today: "2027-01-01" });
  same("month", dec.month, "2026-12");
  same("December", dec.now, { amount: 1200396.5, rows: 38, quantity: 457 });
  same("November", dec.before, { amount: 2570956.5, rows: 74, quantity: 898 });
  same("target", dec.target, 1284000);
  same("regions", part(dec, "Region"), [
    { name: "West", now: 463860, before: 299175, target: 281000 },
    { name: "South", now: 378572.5, before: 1231134.5, target: 372000 },
    { name: "North", now: 236602, before: 348963, target: 324000 },
    { name: "East", now: 121362, before: 691684, target: 307000 },
  ]);
  same("best customer", part(dec, "Customer")[0], { name: "Sneha Khan", now: 290610, before: 5462.5, target: null });
  same("note on cancelled orders", dec.notes, ["The total includes 5 orders marked cancelled, worth ₹2,26,505."]);

  // January 2026 is compared with December 2025, which is in another sheet.
  same("December 2025", (await buildReport(setup, tables, run, { month: "2026-01" })).before?.amount, 728013.8);
  const kept = await buildReport(setup, tables, run, { leaveOut: true });
  same("without cancelled orders", kept.now.amount, 1200396.5 - 226505);

  for (const month of setup.months) {
    const r = await buildReport(setup, tables, run, { month });
    for (const p of r.parts) {
      same(`${month} by ${p.breakdown.label}`, p.rows.reduce((n, x) => n + x.now, 0), r.now.amount);
      if (r.before) same(`${month} by ${p.breakdown.label}, last month`, p.rows.reduce((n, x) => n + (x.before ?? 0), 0), r.before.amount);
    }
  }

  // An unfinished month is compared with the same days of last month, and a copy of the file is not counted twice.
  await conn.run("CREATE TABLE sales_now AS SELECT * FROM demo_traders_sales_2026 WHERE order_date <= DATE '2026-11-11'");
  const now: TableInfo = { ...tables.find((t) => t.name === setup.table)!, name: "sales_now", source: "Sales_now.xlsx" };
  const s2 = (await setupReport([now, ...tables.filter((t) => t.name !== setup.table)], run))!;
  const half = await buildReport(s2, [now, ...tables], run, { today: "2026-11-13" });
  const days = async (from: string, to: string) => Number((await run(`SELECT sum(amount) AS v FROM demo_traders_sales_2026 WHERE order_date BETWEEN DATE '${from}' AND DATE '${to}'`)).rows[0].v);
  same("unfinished month", [half.upTo, half.beforeLabel], [11, "1 to 11 October 2026"]);
  same("unfinished month's total", half.now.amount, await days("2026-11-01", "2026-11-11"));
  same("the same days", half.before?.amount, await days("2026-10-01", "2026-10-11"));
  const s3 = (await setupReport([...tables, { ...now, source: "Copy.xlsx" }], run))!;
  same("a second copy", (await buildReport(s3, [...tables, now], run, { month: "2026-10" })).now.amount, 3050644);

  for (const [v, want] of [["2026-12", "2026-12"], ["2026-12-01", "2026-12"], ["Dec-26", "2026-12"], ["December 2026", "2026-12"], ["Sept", "*-09"], ["12/2026", "2026-12"], ["North", null], ["13/2026", null]] as const)
    same(`month "${v}"`, readMonth(v), want);

  const pdf = Buffer.from(await monthPdf(dec));
  same("PDF made", pdf.subarray(0, 5).toString(), "%PDF-");

  console.log(failures ? `\n${failures} problem(s) with the monthly report.` : "The monthly report matches the demo file.");
  process.exit(failures ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
