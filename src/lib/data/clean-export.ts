"use client";

import Papa from "papaparse";
import { toConfirm } from "./quality";
import { tableCsv } from "./session";
import type { TableInfo } from "./types";

type ExcelValue = string | number | boolean | Date | null;

/** A cell as Excel should hold it: real numbers and dates, and text for codes and very long numbers. */
function excelValue(text: string, type: string): ExcelValue {
  if (text === "") return null;
  if (/^(DATE|TIMESTAMP)/i.test(type)) {
    const d = new Date(`${text.slice(0, 10)}T${text.slice(11, 19) || "00:00:00"}Z`);
    return Number.isNaN(d.getTime()) ? text : d;
  }
  if (/^BOOL/i.test(type)) return text === "true";
  if (/INT|DOUBLE|FLOAT|DECIMAL|REAL/i.test(type)) {
    const n = Number(text);
    // Excel keeps 15 digits: longer account numbers would lose their last ones.
    return Number.isFinite(n) && text.replace(/\D/g, "").length <= 15 ? n : Number.isFinite(n) && /[.e]/i.test(text) ? n : text;
  }
  return text;
}

function sheetName(t: TableInfo, taken: Set<string>): string {
  const own = t.source.split(" › ")[1] ?? t.name;
  const base = own.replace(/[\\/?*[\]:]/g, " ").replace(/^'|'$/g, "").trim().slice(0, 31) || "Data";
  let name = base;
  for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${base.slice(0, 27)} ${n}`;
  taken.add(name.toLowerCase());
  return name;
}

/** Downloads the cleaned tables as one Excel file, a sheet each, plus a sheet listing every change. */
export async function downloadCleanExcel(tables: TableInfo[]): Promise<void> {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = "AskSheet";
  const bold = { bold: true };
  const fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF4F4F5" } } as const;
  const taken = new Set(["changes made", "please confirm"]);
  const sheets = new Map<string, string>();

  for (const t of tables) {
    const name = sheetName(t, taken);
    sheets.set(t.name, name);
    const ws = wb.addWorksheet(name, { views: [{ state: "frozen", ySplit: 1 }] });
    const grid = Papa.parse<string[]>((await tableCsv(t.name)).trimEnd()).data;
    // The headings as they were in the file ("Order ID"), not the short names used for questions (order_id).
    const heading = new Map(t.cleaning.renamedColumns.filter((r) => r.from !== "(blank)").map((r) => [r.to, r.from]));
    const head = ws.addRow(t.columns.map((c) => heading.get(c.name) ?? c.name));
    head.font = bold;
    head.eachCell((cell) => (cell.fill = fill));
    for (const row of grid.slice(1)) ws.addRow(t.columns.map((c, i) => excelValue(row[i] ?? "", c.type)));
    t.columns.forEach((c, i) => {
      const col = ws.getColumn(i + 1);
      const longest = grid.slice(0, 200).reduce((n, r) => Math.max(n, (r[i] ?? "").length), 0);
      col.width = Math.min(50, Math.max(11, longest + 2, String(head.getCell(i + 1).value ?? "").length + 3));
      if (/^DATE/i.test(c.type)) col.numFmt = "dd/mm/yyyy";
      else if (/^TIMESTAMP/i.test(c.type)) col.numFmt = "dd/mm/yyyy hh:mm";
      else if (/INT/i.test(c.type)) col.numFmt = "0";
    });
    ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: t.columns.length } };
  }

  const changes = wb.addWorksheet("Changes made", { views: [{ state: "frozen", ySplit: 1 }] });
  changes.columns = [{ width: 22 }, { width: 13 }, { width: 20 }, { width: 30 }, { width: 24 }, { width: 70 }];
  const head = changes.addRow(["Sheet", "Row in file", "Column", "Before", "Now", "What was done"]);
  head.font = bold;
  head.eachCell((cell) => (cell.fill = fill));
  const todo: [string, string, string, string][] = [];
  for (const t of tables) {
    const sheet = sheets.get(t.name)!;
    const c = t.cleaning;
    for (const line of [
      c.numbersFixed && `${c.numbersFixed} numbers written as text (₹, commas) turned into numbers`,
      c.datesFixed && `${c.datesFixed} dates put in the same format`,
      c.blanksStandardized && `${c.blanksStandardized} “NA” or “-” values made blank`,
      c.emptyRowsRemoved && `${c.emptyRowsRemoved} empty rows removed`,
      c.totalRowsRemoved && `${c.totalRowsRemoved} “Total” rows removed, so sums aren't doubled`,
    ]) {
      if (line) changes.addRow([sheet, "", "", "", "", line]);
    }
    for (const f of t.quality?.fixed ?? []) {
      for (const r of f.rows) changes.addRow([sheet, t.quality!.fileRowNumbers ? r.row : "", f.column ?? "(whole row)", r.value, r.now ?? "", r.note ?? f.title]);
      if (f.count > f.rows.length) changes.addRow([sheet, "", f.column ?? "(whole row)", "", "", `…and ${f.count - f.rows.length} more like these`]);
    }
    for (const i of toConfirm(t.quality)) todo.push([sheet, i.column ?? "", i.title, `${i.advice} ${t.quality!.fileRowNumbers ? "Rows in your original file" : "Rows on the clean sheet"}: ${i.rows.slice(0, 20).map((r) => r.row).join(", ")}`]);
  }
  if (changes.rowCount === 1) changes.addRow(["", "", "", "", "", "Nothing needed fixing."]);

  if (todo.length) {
    const ws = wb.addWorksheet("Please confirm");
    ws.columns = [{ width: 22 }, { width: 20 }, { width: 50 }, { width: 80 }];
    const h = ws.addRow(["Sheet", "Column", "Problem", "What to do"]);
    h.font = bold;
    h.eachCell((cell) => (cell.fill = fill));
    todo.forEach((r) => (ws.addRow(r).alignment = { wrapText: true, vertical: "top" }));
  }

  const files = new Set(tables.map((t) => t.source.split(" › ")[0]));
  const base = files.size === 1 && !tables[0].sheetUrl ? [...files][0].replace(/\.[^.]+$/, "") : "asksheet";
  const blob = new Blob([await wb.xlsx.writeBuffer()], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `${base.replace(/[^\p{L}\p{M}\p{N} _.-]+/gu, "-")}-clean.xlsx`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
