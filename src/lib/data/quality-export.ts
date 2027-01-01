"use client";

import { KIND_LABEL, isNote, type QualityReport } from "./quality";
import type { TableInfo } from "./types";

const SEVERITY_TEXT = { high: "High", medium: "Medium", low: "Low" } as const;
const SEVERITY_FILL = { high: "FFFEE2E2", medium: "FFFEF3C7", low: "FFE0F2FE" } as const;

/** Downloads the data check as an Excel file: a summary sheet and a sheet with every affected row. */
export async function downloadQualityExcel(table: TableInfo, report: QualityReport) {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = "AskSheet";

  const sum = wb.addWorksheet("Summary");
  sum.columns = [{ width: 34 }, { width: 22 }, { width: 14 }, { width: 12 }, { width: 70 }];
  sum.addRow(["Data check report"]).font = { bold: true, size: 14 };
  sum.addRow(["Table", table.name]);
  sum.addRow(["Source", table.source]);
  sum.addRow(["Checked on", new Date(report.checkedAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })]);
  sum.addRow(["Rows checked", report.rowsChecked]);
  sum.addRow(["Rows to confirm", report.affectedRows]);
  sum.addRow(["Clean rows", `${report.score}%`]);
  const c = table.cleaning;
  sum.addRow([
    "Fixed automatically",
    [
      c.duplicateRowsRemoved && `${c.duplicateRowsRemoved} duplicate rows removed`,
      c.emptyRowsRemoved && `${c.emptyRowsRemoved} empty rows removed`,
      c.numbersFixed && `${c.numbersFixed} numbers fixed`,
      c.datesFixed && `${c.datesFixed} dates standardized`,
      c.blanksStandardized && `${c.blanksStandardized} NA/- values blanked`,
    ]
      .filter(Boolean)
      .join(", ") || "Nothing needed",
  ]);
  for (let r = 2; r <= 8; r++) sum.getCell(r, 1).font = { bold: true };
  sum.addRow([]);
  const head = sum.addRow(["Problem", "Column", "Rows", "Priority", "What to do"]);
  head.font = { bold: true };
  head.eachCell((cell) => (cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF4F4F5" } }));
  if (!report.issues.length && !report.fixed?.length) sum.addRow(["No problems found", "", 0, "", "The data looks clean."]);
  const fixed = new Set(report.fixed ?? []);
  const all = [...report.issues, ...fixed];
  for (const i of all) {
    const row = sum.addRow([i.title, i.column ?? "(whole row)", i.count, fixed.has(i) ? "Fixed" : isNote(i) ? "Note" : SEVERITY_TEXT[i.severity], i.advice]);
    row.getCell(4).fill = { type: "pattern", pattern: "solid", fgColor: { argb: fixed.has(i) ? "FFD1FAE5" : SEVERITY_FILL[i.severity] } };
    row.alignment = { wrapText: true, vertical: "top" };
  }

  const cols = table.columns.map((col) => col.name);
  const rowsWs = wb.addWorksheet("Affected rows");
  const header = ["Problem", "Column", report.fileRowNumbers ? "Row in file" : "Row", "Value", "Fixed to", "Note", ...cols];
  rowsWs.columns = header.map((h, idx) => ({ width: idx === 0 ? 26 : idx === 5 ? 30 : Math.max(12, h.length + 2) }));
  const h = rowsWs.addRow(header);
  h.font = { bold: true };
  rowsWs.views = [{ state: "frozen", ySplit: 1 }];
  for (const i of all) {
    for (const r of i.rows) {
      const row = rowsWs.addRow([KIND_LABEL[i.kind], i.column ?? "", r.row, r.value, r.now ?? "", r.note ?? "", ...cols.map((name) => r.record[name] ?? null)]);
      const at = cols.indexOf(i.column ?? "");
      if (at >= 0) row.getCell(7 + at).fill = { type: "pattern", pattern: "solid", fgColor: { argb: SEVERITY_FILL[i.severity] } };
    }
    if (i.rows.length > 0 && i.count > i.rows.length) {
      rowsWs.addRow([KIND_LABEL[i.kind], i.column ?? "", "", "", "", `…and ${i.count - i.rows.length} more rows like these`]).font = { italic: true };
    }
  }

  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `data-check-${table.name}-${new Date().toISOString().slice(0, 10)}.xlsx`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
