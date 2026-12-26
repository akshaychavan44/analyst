import type { Cell, ChartSpec, QueryResult } from "@/lib/data/types";
import { COLORS } from "./colors";

/** One bar in the 3D chart. `x` and `z` are positions in the category lists. */
export interface Bar3D {
  x: number;
  z: number;
  value: number;
  color: string;
}

export interface Model3D {
  xName: string;
  xLabels: string[];
  /** What the front-to-back rows are: a second column (month × region), or null when they are measures. */
  zName: string | null;
  zLabels: string[];
  /** One colour per front-to-back row, or null when rows share one colour (too many rows to tell apart). */
  zColors: string[] | null;
  /** The number the bar heights show, or null when each row is its own measure. */
  valueName: string | null;
  bars: Bar3D[];
  /** Set for shares of a whole (pie charts): drawn as a ring, one slice per `z`, with percentages. */
  total: number | null;
}

const MAX_X = 40;
const MAX_Z = 12;
const MAX_BARS = 360;

const label = (v: Cell | undefined) => (v === null || v === undefined || v === "" ? "(blank)" : String(v));

/** Categories in the order they appear, except numbers and dates (2026-01), which go in their natural order. */
function categories(values: string[]): string[] {
  const list = [...new Set(values)];
  if (list.every((v) => /^\d{4}-\d{2}(-\d{2})?([ T].*)?$/.test(v))) return list.sort();
  if (list.every((v) => v.trim() !== "" && Number.isFinite(Number(v)))) return list.sort((a, b) => Number(a) - Number(b));
  return list;
}

/**
 * The second category for the front-to-back direction. Only used when the X labels repeat
 * (e.g. each month appears once per region) and the pair names exactly one row.
 */
function findDepthColumn(spec: ChartSpec, result: QueryResult): string | null {
  const x = spec.x!;
  const { rows } = result;
  if (new Set(rows.map((r) => label(r[x]))).size === rows.length) return null;
  for (const { name } of result.columns) {
    if (name === x || spec.y.includes(name)) continue;
    const numeric = rows.some((r) => typeof r[name] === "number");
    if (numeric && !/year|quarter|month|week|day/i.test(name)) continue;
    const pairs = new Set(rows.map((r) => JSON.stringify([label(r[x]), label(r[name])])));
    if (pairs.size === rows.length) return name;
  }
  return null;
}

/** Numbers the 3D chart can show by height. More than one only when a second category fills the depth. */
export function measures3D(spec: ChartSpec, result: QueryResult): string[] {
  return spec.type !== "none" && spec.x && spec.y.length > 1 && findDepthColumn(spec, result) ? spec.y : [];
}

/** A pie as slices of a ring. Null when it isn't a real share of a whole (a negative, or all zero). */
function buildRing(name: string, value: string, rows: QueryResult["rows"]): Model3D | null {
  const values = rows.map((r) => (typeof r[value] === "number" ? r[value] : 0));
  const total = values.reduce((sum, v) => sum + v, 0);
  if (rows.length > COLORS.length || total <= 0 || values.some((v) => v < 0)) return null;
  const zColors = rows.map((_, i) => COLORS[i]);
  return {
    xName: name,
    xLabels: [""],
    zName: null,
    zLabels: rows.map((r) => label(r[name])),
    zColors,
    valueName: value,
    bars: values.flatMap((v, z) => (v > 0 ? [{ x: 0, z, value: v, color: zColors[z] }] : [])),
    total,
  };
}

/** A slice's share, e.g. "26.3%". */
export const share = (value: number, total: number) => `${((value / total) * 100).toFixed(1)}%`;

/** Turns a chart into a grid of bars, or null when it can't be read well in 3D. */
export function buildModel3D(spec: ChartSpec, result: QueryResult, measure?: string): Model3D | null {
  if (spec.type === "none" || !spec.x || !spec.y.length) return null;
  const { rows } = result;
  const x = spec.x;
  const depth = findDepthColumn(spec, result);

  let model: Model3D;
  if (depth) {
    const value = measure && spec.y.includes(measure) ? measure : spec.y[0];
    let [xName, zName] = [x, depth];
    let xLabels = categories(rows.map((r) => label(r[x])));
    let zLabels = categories(rows.map((r) => label(r[depth])));
    if (zLabels.length > MAX_Z && xLabels.length <= MAX_Z) {
      [xName, zName] = [zName, xName];
      [xLabels, zLabels] = [zLabels, xLabels];
    }
    const zColors = zLabels.length <= COLORS.length ? zLabels.map((_, i) => COLORS[i]) : null;
    const xAt = new Map(xLabels.map((l, i) => [l, i]));
    const zAt = new Map(zLabels.map((l, i) => [l, i]));
    const bars = rows.flatMap((r) => {
      const v = r[value];
      if (typeof v !== "number") return [];
      const z = zAt.get(label(r[zName]))!;
      return [{ x: xAt.get(label(r[xName]))!, z, value: v, color: zColors?.[z] ?? COLORS[0] }];
    });
    model = { xName, xLabels, zName, zLabels, zColors, valueName: value, bars, total: null };
  } else {
    const pie = spec.type === "pie";
    if (pie) {
      const ring = buildRing(x, spec.y[0], rows);
      if (ring) return ring;
    }
    const bars = rows.flatMap((r, xi) =>
      spec.y.flatMap((name, z) => {
        const v = r[name];
        return typeof v === "number" ? [{ x: xi, z, value: v, color: COLORS[(pie ? xi : z) % COLORS.length] }] : [];
      }),
    );
    const zColors = !pie && spec.y.length <= COLORS.length ? spec.y.map((_, i) => COLORS[i]) : null;
    model = {
      xName: x,
      xLabels: rows.map((r) => label(r[x])),
      zName: null,
      zLabels: spec.y,
      zColors,
      valueName: spec.y.length === 1 ? spec.y[0] : null,
      bars,
      total: null,
    };
  }

  const tooBig = model.xLabels.length > MAX_X || model.zLabels.length > MAX_Z || model.bars.length > MAX_BARS;
  return tooBig || !model.bars.length ? null : model;
}

/** Round-number steps for the height scale. Always includes zero, so bar heights compare honestly. */
export function niceTicks(values: number[], count = 5): number[] {
  const lo = Math.min(0, ...values);
  const hi = Math.max(0, ...values);
  if (lo === hi) return [0, 1];
  const raw = (hi - lo) / count;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].find((m) => m * pow >= raw * 0.999)! * pow;
  const ticks: number[] = [];
  for (let i = Math.floor(lo / step + 1e-9); i <= Math.ceil(hi / step - 1e-9); i++) {
    ticks.push(Number((i * step).toPrecision(12)));
  }
  return ticks;
}
