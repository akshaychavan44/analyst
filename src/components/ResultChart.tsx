"use client";

import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell as PieCell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { ChartSpec, QueryResult } from "@/lib/data/types";

const COLORS = ["#2563eb", "#16a34a", "#ea580c", "#9333ea", "#0891b2", "#dc2626", "#ca8a04", "#4b5563"];

/** Keeps the AI's chart choice only if it fits the actual result; otherwise guesses a sensible one. */
export function resolveChart(spec: ChartSpec | null, result: QueryResult): ChartSpec {
  const names = result.columns.map((c) => c.name);
  const numeric = names.filter((n) => result.rows.some((r) => typeof r[n] === "number"));
  const text = names.filter((n) => !numeric.includes(n));
  if (result.rows.length < 2 || result.rows.length > 500) return { type: "none", x: null, y: [] };

  if (spec && spec.type !== "none" && spec.x && names.includes(spec.x)) {
    const y = spec.y.filter((n) => numeric.includes(n) && n !== spec.x);
    if (y.length) {
      if (spec.type === "pie" && (result.rows.length > 8 || y.length > 1)) return { type: "bar", x: spec.x, y };
      return { type: spec.type, x: spec.x, y };
    }
  }
  if (spec?.type === "none") return spec;
  if (text.length >= 1 && numeric.length >= 1 && result.rows.length <= 50) {
    return { type: "bar", x: text[0], y: numeric.slice(0, 3) };
  }
  return { type: "none", x: null, y: [] };
}

export function ResultChart({ spec, result }: { spec: ChartSpec; result: QueryResult }) {
  if (spec.type === "none" || !spec.x) return null;
  const data = result.rows;
  const x = spec.x;

  return (
    <div className="h-80 w-full">
      <ResponsiveContainer width="100%" height="100%">
        {spec.type === "pie" ? (
          <PieChart>
            <Pie data={data} dataKey={spec.y[0]} nameKey={x} outerRadius={110} label>
              {data.map((_, i) => (
                <PieCell key={i} fill={COLORS[i % COLORS.length]} />
              ))}
            </Pie>
            <Tooltip />
            <Legend />
          </PieChart>
        ) : spec.type === "line" ? (
          <LineChart data={data}>
            <CartesianGrid strokeDasharray="3 3" stroke="#e4e4e7" />
            <XAxis dataKey={x} tick={{ fontSize: 12 }} />
            <YAxis tick={{ fontSize: 12 }} />
            <Tooltip />
            <Legend />
            {spec.y.map((k, i) => (
              <Line key={k} type="linear" dataKey={k} stroke={COLORS[i % COLORS.length]} strokeWidth={2} dot={false} />
            ))}
          </LineChart>
        ) : (
          <BarChart data={data}>
            <CartesianGrid strokeDasharray="3 3" stroke="#e4e4e7" />
            <XAxis dataKey={x} tick={{ fontSize: 12 }} />
            <YAxis tick={{ fontSize: 12 }} />
            <Tooltip />
            <Legend />
            {spec.y.map((k, i) => (
              <Bar key={k} dataKey={k} fill={COLORS[i % COLORS.length]} radius={[4, 4, 0, 0]} />
            ))}
          </BarChart>
        )}
      </ResponsiveContainer>
    </div>
  );
}
