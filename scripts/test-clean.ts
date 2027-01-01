/**
 * Automatic cleaning test: npm run test:clean
 * Checks that uploads are cleaned (duplicates, spellings, wrong values) and, just as important, that real
 * data is never lost. Uses small made-up tables and the demo workbook, whose right totals are known.
 */
import path from "node:path";
import ExcelJS from "exceljs";
import { cleanTable, type CleanTable } from "../src/lib/data/autofix";
import { toConfirm } from "../src/lib/data/quality";
import type { Cell } from "../src/lib/data/types";

let failures = 0;
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
function check(name: string, got: unknown, want: unknown) {
  if (same(got, want)) return console.log(`  ✓ ${name}`);
  failures++;
  console.log(`  ✗ ${name}: expected ${JSON.stringify(want)}, got ${JSON.stringify(got)}`);
}
const col = (t: CleanTable, name: string) => t.rows.map((r) => r[t.columns.indexOf(name)]);
const clean = (header: string, ...rows: Cell[][]) => cleanTable([header.split("|"), ...rows]);
const people = (extra: Cell[][]) =>
  clean(
    "Customer ID|Name|Phone|Email|City",
    ["C1", "Asha", "9000000001", "asha@example.com", "Pune"],
    ["C2", "Ravi", "9000000002", "ravi@example.com", "Pune"],
    ["C3", "Meera", "9000000003", "meera@example.com", "Delhi"],
    ["C4", "John", "9000000004", "john@example.com", "Delhi"],
    ["C5", "Sara", "9000000005", "sara@example.com", "Pune"],
    ["C6", "Omar", "9000000006", "omar@example.com", "Delhi"],
    ...extra,
  );

console.log("\n1) Fixed automatically");
let t = people([["C1", "asha", "+91 90000 00001", "asha@example.com", " PUNE "]]);
check("a copy with other capitals and phone format is removed", t.rows.length, 6);
t = people([["C2", "Ravi", "9000099999", "ravi@example.com", "Pune"]]);
check("the same person typed twice becomes one row", [t.rows.length, t.rows[1][2]], [6, "9000000002"]);
check("the dropped phone number is written down", t.quality.fixed!.some((f) => f.rows[0].note?.includes("phone 9000099999")), true);
t = people([["C7", "Lata", "98765", "lata.example.com", "Pune"], ["C8", "Dev", "09000000008", "dev@example,com", "pune"]]);
check("wrong phone cleared, 0-prefix removed", col(t, "phone").slice(6), [null, "9000000008"]);
check("wrong email cleared, comma corrected", col(t, "email").slice(6), [null, "dev@example.com"]);
check("the old values are kept in the list of changes", t.quality.fixed!.flatMap((f) => f.rows.map((r) => r.value)).includes("lata.example.com"), true);
check("nothing left to confirm", toConfirm(t.quality), []);
t = clean(
  "Date|Dept|Paid Days|Amount",
  ...Array.from({ length: 12 }, (_, i): Cell[] => [`${i + 1}/05/2026`, i % 2 ? "Sales" : "HR", 7 + i, 100 + i]),
  ["31/02/2026", "sales", "ten", "Rs. 1,500/-"],
  ["05/25/2026", "hr", "12 days", "(200)"],
  ["45/13/2026", "HR", 9, "abc"],
);
check("impossible dates cleared, 05/25 read as 25 May", col(t, "date").slice(12), [null, "2026-05-25", null]);
check("words and units become numbers", col(t, "paid_days").slice(12), [10, 12, 9]);
check("money text becomes numbers, nonsense is cleared", col(t, "amount").slice(12), [1500, -200, null]);
check("one spelling per department", [...new Set(col(t, "dept"))].sort(), ["HR", "Sales"]);

console.log("\n2) Real data is never lost");
t = clean("Order ID|Customer|Product|Qty|Amount", ...Array.from({ length: 9 }, (_, i): Cell[] => [`S${i}`, `C${i}`, "Pen", i, i * 10]), ["S8", "C3", "Chair", 1, 999]);
check("two different sales with one ID both stay", t.rows.length, 10);
check("and the person is asked about it", toConfirm(t.quality).map((i) => i.kind), ["duplicate_ids"]);
t = clean("Order ID|Customer|Product|Status", ...Array.from({ length: 9 }, (_, i): Cell[] => [`S${i}`, `C${i}`, `P${i}`, "Paid"]), ["S8", "C8", "P1", "Paid"]);
check("a second product on the same order stays", t.rows.length, 10);
t = clean("Customer ID|Phone", ...Array.from({ length: 6 }, (_, i): Cell[] => [`C${i}`, `900000000${i}`]), ["C5", "9111111111"]);
check("a second phone number in a phone list stays", t.rows.length, 7);
t = people([["C7", "Ana", "+1 415 555 0100", "", "Pune"], ["C8", "Raj", "9000000008 / 9000000009", "", "Pune"], ["C9", "Ria", "9000000006", "", "Delhi"]]);
check("foreign, double and shared phone numbers stay", col(t, "phone").slice(6), ["+1 415 555 0100", "9000000008 / 9000000009", "9000000006"]);
check("blank emails stay blank", col(t, "email").slice(6), [null, null, null]);
t = clean("Name|Grade", ...Array.from({ length: 12 }, (_, i): Cell[] => [`N${i}`, ["A+", "A-", "A", "B+"][i % 4]]));
check("A+, A- and A stay different", new Set(col(t, "grade")).size, 4);
t = clean("Item|Size", ...Array.from({ length: 12 }, (_, i): Cell[] => [`N${i}`, i === 11 ? "XL" : 36 + i]));
check("XL among number sizes stays", col(t, "size")[11], "XL");
t = clean("Name|Invoice No", ...Array.from({ length: 12 }, (_, i): Cell[] => [`N${i}`, i === 11 ? "12A" : 36 + i]));
check("invoice 12A among numbers stays", col(t, "invoice_no")[11], "12A");
t = clean("Name|Employee Mail ID", ...Array.from({ length: 8 }, (_, i): Cell[] => [`N${i}`, `user${i}`]));
check("a column of user names isn't emptied", col(t, "employee_mail_id").filter(Boolean).length, 8);
t = clean("Name|Amount", ...Array.from({ length: 12 }, (_, i): Cell[] => [`N${i}`, i === 11 ? 450000 : 100 + i]));
check("an unusually big amount stays", col(t, "amount")[11], 450000);

async function demo() {
  console.log("\n3) Demo workbook");
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(path.join(__dirname, "..", "public", "demo", "AskSheet_Demo.xlsx"));
  const sheets = new Map<string, CleanTable>();
  wb.eachSheet((ws) => {
    const grid: Cell[][] = [];
    ws.eachRow({ includeEmpty: true }, (row, n) => {
      grid[n - 1] = Array.from((row.values as unknown[]).slice(1), (v) =>
        v instanceof Date ? v.toISOString().slice(0, 10) : v && typeof v === "object" ? ((v as { result?: Cell }).result ?? null) : ((v as Cell) ?? null),
      );
    });
    sheets.set(ws.name, cleanTable(Array.from(grid, (r) => r ?? [])));
  });
  const sales = sheets.get("Sales_2026")!;
  const total = (s: CleanTable, c: string) => Math.round(col(s, c).reduce<number>((a, v) => a + Number(v), 0) * 100) / 100;
  check("2026 sales: all 620 orders and the right total", [sales.rows.length, total(sales, "amount")], [620, 20517459]);
  check("2025 sales: all 260 orders and the right total", [sheets.get("Sales_2025")!.rows.length, total(sheets.get("Sales_2025")!, "amount")], [260, 7647193.8]);
  check("4 region names", [...new Set(col(sales, "region"))].sort(), ["East", "North", "South", "West"]);
  check("customer typed twice is one row", sheets.get("Customers")!.rows.length, 60);
  check("only the two sales sharing one order ID are left to confirm", [...sheets].flatMap(([n, s]) => toConfirm(s.quality).map((i) => `${n} ${i.kind} ${i.column}`)), ["Sales_2026 duplicate_ids order_id"]);
  for (const [name, s] of sheets) {
    const again = cleanTable([s.columns, ...s.rows.map((r) => r.slice())]);
    check(`${name}: cleaning twice changes nothing more`, [again.rows, again.quality.fixed], [s.rows, []]);
  }
}

demo().then(() => {
  console.log(failures ? `\n${failures} problem(s) found.` : "\nAll cleaning checks passed.");
  process.exit(failures ? 1 : 0);
});
