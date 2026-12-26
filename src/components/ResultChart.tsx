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
import { Box, ChartColumn } from "lucide-react";
import { useCallback, useMemo, useState } from "react";
import { COLORS } from "@/lib/charts/colors";
import { buildModel3D, measures3D } from "@/lib/charts/model3d";
import type { ChartSpec, QueryResult } from "@/lib/data/types";
import { Chart3D } from "./Chart3D";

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

/** The chart for an answer or report, with a 2D / 3D switch. 2D is the default because it reads most exactly. */
export function ResultChart({ spec, result }: { spec: ChartSpec; result: QueryResult }) {
  const [mode, setMode] = useState<"2d" | "3d">("2d");
  const [failed, setFailed] = useState(false);
  const [measure, setMeasure] = useState<string | undefined>();
  const model = useMemo(() => buildModel3D(spec, result, measure), [spec, result, measure]);
  const measures = useMemo(() => measures3D(spec, result), [spec, result]);
  const onError = useCallback(() => {
    setFailed(true);
    setMode("2d");
  }, []);
  if (spec.type === "none" || !spec.x) return null;

  const show3d = mode === "3d" && model !== null;
  const tab = (on: boolean) =>
    `inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-medium disabled:opacity-40 ${
      on ? "bg-black text-white" : "text-zinc-600 enabled:hover:text-black"
    }`;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-end gap-2">
        {show3d && measures.length > 1 && (
          <select
            aria-label="Number to show"
            value={measure ?? measures[0]}
            onChange={(e) => setMeasure(e.target.value)}
            className="mr-auto min-w-0 max-w-full rounded-lg border border-zinc-200 bg-white px-2 py-1.5 text-xs"
          >
            {measures.map((m) => (
              <option key={m}>{m}</option>
            ))}
          </select>
        )}
        <div className="inline-flex rounded-full bg-zinc-100 p-1" role="group" aria-label="Chart style">
          <button aria-pressed={!show3d} onClick={() => setMode("2d")} className={tab(!show3d)}>
            <ChartColumn className="size-3.5" /> 2D
          </button>
          <button
            aria-pressed={show3d}
            disabled={!model || failed}
            title={failed ? "3D isn't available in this browser" : model ? "Turn this chart in 3D" : "Too many bars to read in 3D"}
            onClick={() => setMode("3d")}
            className={tab(show3d)}
          >
            <Box className="size-3.5" /> 3D
          </button>
        </div>
      </div>
      {failed && <p className="text-xs text-amber-700">3D couldn&apos;t open in this browser, so here is the 2D chart.</p>}
      {show3d ? <Chart3D model={model} onError={onError} /> : <FlatChart spec={spec} result={result} />}
    </div>
  );
}

function FlatChart({ spec, result }: { spec: ChartSpec; result: QueryResult }) {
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
