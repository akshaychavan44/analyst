import type { ChartSpec, QueryResult } from "@/lib/data/types";
import { COLORS } from "./colors";

/** A chart the person asked for in words: a certain type, or "any" for just "a chart". */
export type WantedChart = "pie" | "bar" | "line" | "any";

/** One colour per slice, so this is also the most slices a pie can have. */
const MAX_SLICES = COLORS.length;

const NOT_WANTED =
  /\b(?:instead of|rather than|without|not|no|don'?t \w+)\s+(?:an?\s+|the\s+|any\s+)?(?:(?:pie|donut|doughnut|bar|column|line)\b\s*)?(?:charts?\b|graphs?\b)?/gi;
const NAMED =
  /\b(pie|donut|doughnut|bar|column|line)[\s-]*(?:charts?|graphs?|diagrams?)\b|\b(?:as|in|into|to|give|show)\s+(?:me\s+)?(?:an?\s+|the\s+)?(pie|donut|doughnut|bar|line)\b/gi;

/** Hindi chart words, as people type or say them: "पाई चार्ट", "बार ग्राफ", "बिना चार्ट", "चार्ट नहीं चाहिए". */
const inEnglish = (q: string) =>
  q
    .normalize("NFD")
    .replace(/(?:चार्ट|ग्राफ\u093c?)\s+(?:के\s+)?(?:बिना|नहीं|मत|न)(?=\s|$)/g, " ")
    .replace(/बिना\s+/g, "without ")
    .replace(/(?:पाई|पाइ|पाय)(?=\s*(?:चार्ट|ग्राफ|chart|graph))/g, "pie")
    .replace(/(?:बार|कॉलम)(?=\s*(?:चार्ट|ग्राफ|chart|graph))/g, "bar")
    .replace(/(?:लाइन|लाईन)(?=\s*(?:चार्ट|ग्राफ|chart|graph))/g, "line")
    .replace(/चार्ट|ग्राफ\u093c?/g, "chart");

/** Which chart the question asks for, or null. With several named ("change pie chart to bar chart"), the last one counts. */
export function wantedChart(question: string): WantedChart | null {
  const q = inEnglish(question).replace(/\bcharts? of accounts?\b/gi, " ").replace(NOT_WANTED, " ");
  const last = [...q.matchAll(NAMED)].at(-1);
  if (last) {
    const name = (last[1] ?? last[2]).toLowerCase();
    return name === "line" ? "line" : name === "bar" || name === "column" ? "bar" : "pie";
  }
  return /\b(?:chart|graph)s?\b/i.test(q) ? "any" : null;
}

const canShare = (result: QueryResult, y: string) => {
  const values = result.rows.map((r) => (typeof r[y] === "number" ? (r[y] as number) : 0));
  return values.every((v) => v >= 0) && values.some((v) => v > 0);
};

/**
 * Keeps the AI's chart choice only if it fits the actual result; otherwise guesses a sensible one.
 * A chart the person asked for by name wins over the AI's choice whenever the result can be drawn that way.
 */
export function resolveChart(spec: ChartSpec | null, result: QueryResult, wanted: WantedChart | null = null): ChartSpec {
  const none: ChartSpec = { type: "none", x: null, y: [] };
  const names = result.columns.map((c) => c.name);
  const numeric = names.filter((n) => result.rows.some((r) => typeof r[n] === "number"));
  const text = names.filter((n) => !numeric.includes(n));
  if (result.rows.length < 2 || result.rows.length > 500) return none;
  if (spec?.type === "none" && !wanted) return spec;

  let type: ChartSpec["type"] = spec && spec.type !== "none" ? spec.type : "bar";
  if (wanted && wanted !== "any") type = wanted;

  let x = spec?.x && names.includes(spec.x) ? spec.x : null;
  let y = x ? spec!.y.filter((n) => numeric.includes(n) && n !== x) : [];
  if (!x || !y.length) {
    // The AI named no usable columns: label by the first text column (or, when asked, the first column).
    x = text[0] ?? (wanted ? names[0] : null);
    y = numeric.filter((n) => n !== x).slice(0, 3);
    if (!x || !y.length || result.rows.length > 50) return none;
    if (!wanted) type = "bar";
  }
  if (type === "pie") {
    if (wanted === "pie") y = y.slice(0, 1);
    if (result.rows.length > MAX_SLICES || y.length > 1 || !canShare(result, y[0])) type = "bar";
  }
  return { type, x, y };
}

/** Says why the chart the person asked for isn't the one shown. Null when they got it (or didn't ask). */
export function chartNote(wanted: WantedChart | null, chart: ChartSpec, result: QueryResult, missing: string[] = []): string | null {
  const rows = result.rows.length;
  if (!wanted || rows === 0) return null;
  if (chart.type === "none" && rows === 1 && missing.length) {
    return `No chart here: only a single row is left to draw from, because ${missing.join(", ")} isn't loaded right now. Add that file again under “Your data”, then ask once more.`;
  }
  if (chart.type === "none") {
    return rows === 1
      ? "No chart here: this answer is a single row, and a chart needs at least 2 to compare. Try asking for a split, like “total sales by month as a pie chart”."
      : "This result can't be drawn as a chart, so it is shown as a table.";
  }
  if (wanted === "pie" && chart.type !== "pie") {
    return rows > MAX_SLICES
      ? `A pie with ${rows} slices is too crowded to read, so this is a bar chart.`
      : "A pie can only show positive parts of a whole, so this is a bar chart.";
  }
  return null;
}

/** Drops sentences about a chart from the AI's explanation, for when that chart isn't shown. */
export const withoutChartClaims = (text: string) =>
  text
    .split(/(?<=[.!?])\s+/)
    .filter((s) => !/\b(?:charts?|graphs?|pie)\b/i.test(s))
    .join(" ");

/** Tells the AI its one-row result can't be charted, so it can fetch the breakdown instead. */
export const needsMoreRows = (wanted: WantedChart) =>
  `The query ran but returned only 1 row, so the ${wanted === "any" ? "" : `${wanted} `}chart the user asked for cannot be drawn. ` +
  `Return one row per slice/bar (2 to ${MAX_SLICES} rows): split the same number by the category it belongs to (e.g. total sales for every month), ` +
  `reading the detailed data table instead of a one-row summary table.`;
