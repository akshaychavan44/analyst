import type { QueryResult } from "./types";

/** Builds an Excel file for a result, with the question and SQL on a second sheet. Works in browser and server. */
export async function buildWorkbook(
  result: QueryResult,
  info: { title?: string; question: string; sql: string; notes?: string; tables?: string[] },
): Promise<ArrayBuffer> {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = "AskSheet";
  const ws = wb.addWorksheet("Result");
  ws.columns = result.columns.map((c) => ({ header: c.name, key: c.name, width: Math.max(12, c.name.length + 2) }));
  ws.getRow(1).font = { bold: true };
  ws.views = [{ state: "frozen", ySplit: 1 }];
  for (const row of result.rows) ws.addRow(row);

  const about = wb.addWorksheet("About");
  if (info.title) about.addRow(["Report", info.title]);
  if (info.notes?.trim()) about.addRow(["Notes", info.notes.trim()]);
  if (info.tables?.length) about.addRow(["Data used", info.tables.join(", ")]);
  about.addRow(["Question", info.question]);
  about.addRow(["SQL", info.sql]);
  about.addRow(["Created", new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })]);
  about.getColumn(1).font = { bold: true };
  about.getColumn(2).width = 100;
  about.getColumn(2).alignment = { wrapText: true, vertical: "top" };
  about.getColumn(1).alignment = { vertical: "top" };

  return (await wb.xlsx.writeBuffer()) as ArrayBuffer;
}

export function fileSlug(title: string): string {
  return (title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "report").slice(0, 60);
}
