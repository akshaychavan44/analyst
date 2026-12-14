import type { QueryResult } from "@/lib/data/types";
import type { Alert } from "./types";

export interface AlertCheck {
  /** The number being watched right now. */
  value: number | null;
  /** What it is compared against (row before, or value at the last check). */
  base: number | null;
  /** Change in percent from base to value, when it can be worked out. */
  changePct: number | null;
  triggered: boolean;
  message: string;
}

const fmt = (n: number) => n.toLocaleString("en-IN", { maximumFractionDigits: 2 });

function numbers(result: QueryResult, column: string): number[] {
  return result.rows.map((r) => r[column]).filter((v): v is number => typeof v === "number" && Number.isFinite(v));
}

export function describeAlert(a: Pick<Alert, "column_name" | "measure" | "condition" | "threshold">): string {
  const what = a.measure === "total" ? `the total of ${a.column_name}` : `the latest ${a.column_name}`;
  switch (a.condition) {
    case "drops_pct":
      return `${what} drops by ${a.threshold}% or more`;
    case "rises_pct":
      return `${what} rises by ${a.threshold}% or more`;
    case "below":
      return `${what} goes below ${fmt(a.threshold)}`;
    case "above":
      return `${what} goes above ${fmt(a.threshold)}`;
  }
}

/**
 * "latest" watches the last row and compares it with the row before it
 * (e.g. this month vs last month). "total" adds up the column and compares
 * it with the total seen at the previous daily check.
 */
export function checkAlert(
  a: Pick<Alert, "column_name" | "measure" | "condition" | "threshold" | "last_value">,
  result: QueryResult,
): AlertCheck {
  const vals = numbers(result, a.column_name);
  if (vals.length === 0) {
    return { value: null, base: null, changePct: null, triggered: false, message: `No numbers found in ${a.column_name}.` };
  }
  let value: number;
  let base: number | null;
  if (a.measure === "total") {
    value = vals.reduce((s, v) => s + v, 0);
    base = a.last_value;
  } else {
    value = vals[vals.length - 1];
    base = vals.length > 1 ? vals[vals.length - 2] : null;
  }
  const changePct = base !== null && base !== 0 ? ((value - base) / Math.abs(base)) * 100 : null;

  let triggered = false;
  if (a.condition === "below") triggered = value < a.threshold;
  else if (a.condition === "above") triggered = value > a.threshold;
  else if (changePct !== null) {
    triggered = a.condition === "drops_pct" ? changePct <= -a.threshold : changePct >= a.threshold;
  }

  let message = `Now ${fmt(value)}`;
  if (base !== null) {
    const baseLabel = a.measure === "total" ? "at the last check" : "in the row before";
    message += ` (was ${fmt(base)} ${baseLabel}`;
    if (changePct !== null) message += `, ${changePct >= 0 ? "up" : "down"} ${fmt(Math.abs(changePct))}%`;
    message += ")";
  } else if (a.condition === "drops_pct" || a.condition === "rises_pct") {
    message += a.measure === "total" ? ". Will compare from the next daily check." : ". Needs at least 2 rows to compare.";
  }
  return { value, base, changePct, triggered, message };
}
