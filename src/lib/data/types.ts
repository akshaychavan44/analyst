import type { QualityReport } from "./quality";

export type Cell = string | number | boolean | null;

export interface ColumnInfo {
  name: string;
  type: string;
}

export interface TableInfo {
  name: string;
  source: string;
  /** Set when the table came from a Google Sheet link, so saved reports can re-read it live. */
  sheetUrl?: string;
  /** Set when the table is a records list (customers/employees), so saved reports read it live. */
  recordsListId?: string;
  rowCount: number;
  columns: ColumnInfo[];
  cleaning: CleaningReport;
  /** Data check (discrepancy report) made when the file was loaded. */
  quality?: QualityReport;
}

export interface CleaningReport {
  rowsIn: number;
  rowsOut: number;
  emptyRowsRemoved: number;
  emptyColumnsRemoved: number;
  duplicateRowsRemoved: number;
  renamedColumns: { from: string; to: string }[];
  numbersFixed: number;
  datesFixed: number;
  blanksStandardized: number;
}

export interface QueryResult {
  columns: ColumnInfo[];
  rows: Record<string, Cell>[];
}

export interface ChartSpec {
  type: "bar" | "line" | "pie" | "none";
  x: string | null;
  y: string[];
}
