"use client";

import type { QueryResult } from "./types";
import { buildWorkbook } from "./workbook";

/** Downloads a query result as an Excel file, with the question and SQL on a second sheet. */
export async function downloadExcel(result: QueryResult, question: string, sql: string) {
  const buffer = await buildWorkbook(result, { question, sql });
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
