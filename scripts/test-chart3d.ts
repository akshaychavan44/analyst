import assert from "node:assert/strict";
import { buildModel3D, measures3D, niceTicks, share } from "../src/lib/charts/model3d";
import type { Cell, ChartSpec, QueryResult } from "../src/lib/data/types";

/** Checks that the 3D chart puts every number on the right bar. Run: npm run test:chart3d */
const table = (...rows: Record<string, Cell>[]): QueryResult => ({
  columns: Object.keys(rows[0]).map((name) => ({ name, type: "" })),
  rows,
});
const bar = (x: string, ...y: string[]): ChartSpec => ({ type: "bar", x, y });

// Month × region: every row lands on its own bar; a missing pair stays empty, not zero.
const long = table(
  { region: "West", month: "2026-02", sales: 20, orders: 2 },
  { region: "West", month: "2026-01", sales: 10, orders: 1 },
  { region: "East", month: "2026-01", sales: 30, orders: 3 },
);
const m = buildModel3D(bar("month", "sales", "orders"), long)!;
assert.deepEqual([m.xLabels, m.zName, m.zLabels], [["2026-01", "2026-02"], "region", ["West", "East"]]);
assert.deepEqual(m.bars.map((b) => [b.x, b.z, b.value]), [[1, 0, 20], [0, 0, 10], [0, 1, 30]]);
assert.deepEqual(measures3D(bar("month", "sales", "orders"), long), ["sales", "orders"]);
assert.equal(buildModel3D(bar("month", "sales", "orders"), long, "orders")!.bars[2].value, 3);

// One row per label: an extra text column is not a second direction; measures become the rows.
const wide = table({ id: "C1", name: "A", sales: 5, cost: null }, { id: "C2", name: "B", sales: -3, cost: 4 });
const w = buildModel3D(bar("id", "sales", "cost"), wide)!;
assert.deepEqual([w.zName, w.zLabels, w.bars.length], [null, ["sales", "cost"], 3]);

// Repeated labels with nothing to split them by: rows stay separate, nothing is merged or lost.
assert.equal(buildModel3D(bar("a", "n"), table({ a: "x", n: 1 }, { a: "x", n: 2 }))!.bars.length, 2);

// Pie: a ring of shares of the total. A zero gets no slice but stays in the list. A negative can't be a share: bars.
const pie = (...n: number[]) => buildModel3D({ type: "pie", x: "a", y: ["n"] }, table(...n.map((v, i) => ({ a: `p${i}`, n: v }))))!;
const ring = pie(1, 0, 3);
assert.deepEqual([ring.total, ring.zLabels, ring.bars.map((b) => b.z)], [4, ["p0", "p1", "p2"], [0, 2]]);
assert.equal(share(ring.bars[1].value, 4), "75.0%");
assert.deepEqual([pie(1, -2).total, pie(1, -2).xLabels], [null, ["p0", "p1"]]);

// Too many bars: no 3D.
assert.equal(buildModel3D(bar("a", "n"), table(...Array.from({ length: 41 }, (_, i) => ({ a: `r${i}`, n: i })))), null);

// The scale always covers the data and includes zero.
for (const v of [[3, 7], [-5, 12], [-9, -2], [0.013, 0.02], [1234567, 98], [0, 0], [100]]) {
  const t = niceTicks(v);
  assert.ok(t.includes(0) && t[0] <= Math.min(...v) && t.at(-1)! >= Math.max(...v) && t.length <= 8, `${v} -> ${t}`);
}
console.log("3D chart checks passed");
