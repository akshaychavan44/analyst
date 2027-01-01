import type { ChartSpec, ColumnInfo, QueryResult } from "@/lib/data/types";

export type Schedule = "none" | "daily" | "weekly" | "monthly";
export type FileFormat = "excel" | "pdf" | "both";

export interface Report {
  id: string;
  title: string;
  question: string;
  explanation: string;
  /** The user's notes / documentation for this report. */
  notes: string;
  sql: string;
  chart: ChartSpec;
  tables: string[];
  schedule: Schedule;
  /** Weekly: 0 = Sunday … 6 = Saturday. Monthly: day of month 1–28. */
  schedule_day: number;
  format: FileFormat;
  recipients: string[];
  last_result: QueryResult | null;
  last_run_at: string | null;
  last_sent_at: string | null;
  last_error: string | null;
  created_at: string;
}

export type AlertMeasure = "latest" | "total";
export type AlertCondition = "drops_pct" | "rises_pct" | "below" | "above";

export interface Alert {
  id: string;
  report_id: string;
  column_name: string;
  measure: AlertMeasure;
  condition: AlertCondition;
  threshold: number;
  last_value: number | null;
  last_checked_at: string | null;
  last_triggered_at: string | null;
}

export interface Dataset {
  id: string;
  name: string;
  source: string;
  sheet_url: string | null;
  row_count: number;
  columns: ColumnInfo[];
  updated_at: string;
}

export const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export function scheduleText(r: Pick<Report, "schedule" | "schedule_day">): string {
  if (r.schedule === "daily") return "Every morning";
  if (r.schedule === "weekly") return `Every ${WEEKDAYS[r.schedule_day] ?? "Monday"} morning`;
  if (r.schedule === "monthly") return `On day ${r.schedule_day} of every month`;
  return "Not scheduled";
}

/** The owner's view-only link for someone without an account. */
export interface ShareLink {
  token: string;
  title: string;
  report_ids: string[];
  opens: number;
  last_opened_at: string | null;
}

/** What a visitor of that link gets. */
export interface SharedDashboard {
  title: string;
  reports: {
    id: string;
    title: string;
    explanation: string;
    chart: ChartSpec;
    result: QueryResult | null;
    rowCount: number;
    updated_at: string | null;
  }[];
}
