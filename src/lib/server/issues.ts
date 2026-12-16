import "server-only";
import type { IssueTask, TeamOwner } from "@/lib/team/types";
import type { Cell } from "@/lib/data/types";
import { db } from "./db";
import { emailConfigured, escapeHtml, sendEmail, type Attachment } from "./email";
import { siteUrl } from "./reports";

const iso = (v: unknown) => (v ? (v instanceof Date ? v.toISOString() : String(v)) : null);

export function toTask(row: Record<string, unknown>): IssueTask {
  return {
    ...(row as unknown as IssueTask),
    sent_at: iso(row.sent_at),
    reminded_at: iso(row.reminded_at),
    fixed_at: iso(row.fixed_at),
    created_at: iso(row.created_at)!,
  };
}

export const toOwner = (row: Record<string, unknown>) => row as unknown as TeamOwner;

export interface SentIssue {
  sample?: { row: number; value: string; note?: string }[];
  kind: string;
  column: string | null;
  title: string;
  advice: string;
  count: number;
  rows: { row: number; value: string; note?: string; record: Record<string, Cell> }[];
}

/** Builds the Excel file sent to the person who has to fix the problems: one sheet per problem with the full rows. */
async function issuesWorkbook(table: string, issues: SentIssue[]): Promise<Buffer> {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = "AskSheet";
  const sum = wb.addWorksheet("To fix");
  sum.columns = [{ width: 40 }, { width: 20 }, { width: 10 }, { width: 70 }];
  sum.addRow([`Problems found in ${table}`]).font = { bold: true, size: 14 };
  sum.addRow([]);
  const h = sum.addRow(["Problem", "Column", "Rows", "What to do"]);
  h.font = { bold: true };
  for (const i of issues) sum.addRow([i.title, i.column ?? "(whole row)", i.count, i.advice]).alignment = { wrapText: true, vertical: "top" };
  issues.forEach((i, n) => {
    const cols = [...new Set(i.rows.flatMap((r) => Object.keys(r.record)))];
    const ws = wb.addWorksheet(`${n + 1}. ${i.title}`.replace(/[\\/?*[\]:]/g, " ").slice(0, 31));
    ws.addRow(["Row in file", "Value", "Note", ...cols]).font = { bold: true };
    ws.views = [{ state: "frozen", ySplit: 1 }];
    for (const r of i.rows) ws.addRow([r.row, r.value, r.note ?? "", ...cols.map((c) => r.record[c] ?? null)]);
    if (i.count > i.rows.length) ws.addRow(["", `…and ${i.count - i.rows.length} more rows like these`]).font = { italic: true };
    ws.columns.forEach((c) => (c.width = 16));
  });
  return Buffer.from(await wb.xlsx.writeBuffer());
}

function issueHtml(i: { title: string; column_name?: string | null; column?: string | null; advice: string; row_count?: number; count?: number; sample?: { row: number; value: string; note?: string }[]; rows?: { row: number; value: string; note?: string }[] }) {
  const rows = (i.rows?.length ? i.rows : (i.sample ?? [])).slice(0, 8);
  const col = i.column_name ?? i.column;
  const n = i.row_count ?? i.count ?? 0;
  return `<div style="border:1px solid #e4e4e7;border-radius:8px;padding:10px 14px;margin:10px 0">
    <b>${escapeHtml(i.title)}</b> <span style="color:#71717a">(${n} row${n === 1 ? "" : "s"}${col ? `, column ${escapeHtml(col)}` : ""})</span>
    <div style="color:#52525b;font-size:13px;margin:4px 0">${escapeHtml(i.advice)}</div>
    ${rows.length ? `<table style="border-collapse:collapse;font-size:12px">${rows.map((r) => `<tr><td style="padding:2px 8px;color:#71717a">Row ${r.row}</td><td style="padding:2px 8px">${escapeHtml(r.value)}</td><td style="padding:2px 8px;color:#71717a">${escapeHtml(r.note ?? "")}</td></tr>`).join("")}</table>` : ""}
  </div>`;
}

/** Emails one person the problems they need to fix, with an Excel file of the affected rows. */
export async function emailIssues(opts: {
  to: string;
  name: string;
  from: string | null;
  table: string;
  source: string;
  note: string;
  issues: SentIssue[];
  reminder?: boolean;
}) {
  const greeting = opts.name ? `Hi ${escapeHtml(opts.name.split(" ")[0])},` : "Hi,";
  const html = `<div style="font-family:Arial,sans-serif;color:#18181b">
    <p>${greeting}</p>
    <p>${opts.reminder ? "Reminder: these problems" : "The daily data check found problems"} in <b>${escapeHtml(opts.table)}</b>${opts.source ? ` (${escapeHtml(opts.source)})` : ""} that need fixing at the source.</p>
    ${opts.note ? `<p style="background:#f4f4f5;border-radius:8px;padding:8px 12px">${escapeHtml(opts.note).replace(/\n/g, "<br>")}</p>` : ""}
    ${opts.issues.map((i) => issueHtml(i)).join("")}
    <p>The attached Excel file lists every affected row. Please correct them and send the updated file.</p>
    <p style="color:#a1a1aa;font-size:11px">Sent by AskSheet${opts.from ? ` for ${escapeHtml(opts.from)}` : ""} · <a href="${siteUrl()}/team">tracker</a></p></div>`;
  const files: Attachment[] = [];
  if (opts.issues.some((i) => i.rows.length)) {
    files.push({
      filename: `to-fix-${opts.table}-${new Date().toISOString().slice(0, 10)}.xlsx`,
      content: await issuesWorkbook(opts.table, opts.issues),
      contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    });
  }
  const subject = `${opts.reminder ? "Reminder: " : ""}Please fix ${opts.issues.length} data problem${opts.issues.length > 1 ? "s" : ""} in ${opts.table}`;
  await sendEmail([opts.to], subject, html, files);
}

/** Reminder for tasks still open (no attachment, as the rows were sent the first time). */
export async function remindTasks(userEmail: string | null, tasks: IssueTask[]) {
  const t = tasks[0];
  await emailIssues({
    to: t.owner_email,
    name: t.owner_name,
    from: userEmail,
    table: t.table_name,
    source: t.source,
    note: "",
    reminder: true,
    // No attachment on reminders: the saved sample rows are shown in the email body.
    issues: tasks.map((x) => ({ kind: x.kind, column: x.column_name, title: x.title, advice: x.advice, count: x.row_count, rows: [], sample: x.sample })),
  });
  const sql = await db();
  await sql`update issue_tasks set reminded_at = now() where id = any(${tasks.map((x) => x.id)})`;
}

export { emailConfigured };
