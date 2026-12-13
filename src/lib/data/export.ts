"use client";

import type { QueryResult } from "./types";

/** Downloads a query result as an Excel file, with the question and SQL on a second sheet. */
export async function downloadExcel(result: QueryResult, question: string, sql: string) {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = "Analyst";
  const ws = wb.addWorksheet("Result");
  ws.columns = result.columns.map((c) => ({ header: c.name, key: c.name, width: Math.max(12, c.name.length + 2) }));
  ws.getRow(1).font = { bold: true };
  ws.views = [{ state: "frozen", ySplit: 1 }];
  for (const row of result.rows) ws.addRow(row);

  const info = wb.addWorksheet("About");
  info.addRow(["Question", question]);
  info.addRow(["SQL", sql]);
  info.addRow(["Created", new Date().toLocaleString()]);
  info.getColumn(1).font = { bold: true };
  info.getColumn(2).width = 100;

  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  const stamp = new Date().toISOString().slice(0, 10);
  a.download = `analyst-result-${stamp}.xlsx`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
