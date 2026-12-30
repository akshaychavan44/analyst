import "server-only";
import type { QueryResult } from "@/lib/data/types";
import { buildWorkbook, fileSlug } from "@/lib/data/workbook";
import { checkAlert, describeAlert } from "@/lib/reports/alerts";
import type { Alert, Report } from "@/lib/reports/types";
import { db } from "./db";
import { escapeHtml, sendEmail, type Attachment } from "./email";
import { runOnServer, type DatasetRow } from "./engine";
import { buildPdf } from "./pdf";

export type ReportRow = Report & { user_id: string; owner_email: string | null };

const STORED_ROWS = 2000;

function iso(v: unknown): string | null {
  if (!v) return null;
  return v instanceof Date ? v.toISOString() : String(v);
}

export function toReport(row: Record<string, unknown>): ReportRow {
  return {
    ...(row as unknown as ReportRow),
    last_run_at: iso(row.last_run_at),
    last_sent_at: iso(row.last_sent_at),
    created_at: iso(row.created_at)!,
  };
}

export function toAlert(row: Record<string, unknown>): Alert {
  return {
    ...(row as unknown as Alert),
    last_checked_at: iso(row.last_checked_at),
    last_triggered_at: iso(row.last_triggered_at),
  };
}

export async function getReport(userId: string, id: string): Promise<ReportRow | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const sql = await db();
  const [row] = await sql`select * from reports where id = ${id} and user_id = ${userId}`;
  return row ? toReport(row) : null;
}

export async function alertsFor(reportId: string): Promise<Alert[]> {
  const sql = await db();
  const rows = await sql`select * from alerts where report_id = ${reportId} order by created_at`;
  return rows.map(toAlert);
}

/** Re-runs a saved report on fresh data and stores the new result. */
export async function runReport(report: ReportRow): Promise<{ result: QueryResult; notes: string[] }> {
  const sql = await db();
  const datasets = await sql<DatasetRow[]>`
    select name, sheet_url, storage_path, records_list_id, user_id from datasets
    where user_id = ${report.user_id} and name = any(${report.tables})`;
  const missing = report.tables.filter((t) => !datasets.some((d) => d.name === t));
  try {
    if (missing.length) throw new Error(`The saved data for ${missing.join(", ")} is missing. Save the report again.`);
    const out = await runOnServer(report.sql, datasets);
    const stored = { ...out.result, rows: out.result.rows.slice(0, STORED_ROWS) };
    await sql`
      update reports set last_result = ${sql.json(JSON.parse(JSON.stringify(stored)))}, last_run_at = now(), last_error = null
      where id = ${report.id}`;
    return out;
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    await sql`update reports set last_error = ${message}, last_run_at = now() where id = ${report.id}`;
    throw new Error(message);
  }
}

export async function reportFiles(report: ReportRow, result: QueryResult, note?: string): Promise<Attachment[]> {
  const base = `${fileSlug(report.title)}-${new Date().toISOString().slice(0, 10)}`;
  const files: Attachment[] = [];
  if (report.format !== "pdf") {
    const xlsx = await buildWorkbook(result, {
      title: report.title,
      question: report.question,
      sql: report.sql,
      notes: report.notes,
      tables: report.tables,
    });
    files.push({
      filename: `${base}.xlsx`,
      content: Buffer.from(xlsx),
      contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    });
  }
  if (report.format !== "excel") {
    const pdf = await buildPdf(result, { title: report.title, explanation: report.explanation, chart: report.chart, note, notes: report.notes });
    files.push({ filename: `${base}.pdf`, content: Buffer.from(pdf), contentType: "application/pdf" });
  }
  return files;
}

export function siteUrl(): string {
  if (process.env.NEXT_PUBLIC_SITE_URL) return process.env.NEXT_PUBLIC_SITE_URL;
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
  return "http://localhost:3000";
}

function previewTable(result: QueryResult, limit = 15): string {
  const cols = result.columns.map((c) => c.name);
  const cell = (v: unknown) =>
    escapeHtml(v === null || v === undefined ? "" : typeof v === "number" ? v.toLocaleString("en-IN", { maximumFractionDigits: 2 }) : String(v));
  const head = cols.map((c) => `<th style="text-align:left;padding:4px 8px;border-bottom:1px solid #ddd;background:#f4f4f5">${escapeHtml(c)}</th>`).join("");
  const body = result.rows
    .slice(0, limit)
    .map((r) => `<tr>${cols.map((c) => `<td style="padding:4px 8px;border-bottom:1px solid #eee">${cell(r[c])}</td>`).join("")}</tr>`)
    .join("");
  const more = result.rows.length > limit ? `<p style="color:#71717a;font-size:12px">Showing ${limit} of ${result.rows.length} rows. The full result is attached.</p>` : "";
  return `<table style="border-collapse:collapse;font-size:13px;font-family:Arial,sans-serif">${`<tr>${head}</tr>`}${body}</table>${more}`;
}

export function recipientsOf(report: ReportRow): string[] {
  const list = report.recipients.filter(Boolean);
  return list.length ? list : report.owner_email ? [report.owner_email] : [];
}

/** Reserved for examples and tests (RFC 2606): mail to these always bounces back to the sender. */
const TEST_ADDRESS = /@(?:[^@]+\.)?(?:example\.(?:com|net|org)|example|test|invalid|localhost)$/i;

/**
 * Who gets the automatic morning email. Leaves out test addresses and anyone who asked
 * for it to stop (NO_MORNING_EMAIL in Vercel, comma-separated). "Email now" is not affected.
 */
export function morningRecipientsOf(report: ReportRow): string[] {
  const stopped = (process.env.NO_MORNING_EMAIL ?? "").toLowerCase().split(/[\s,;]+/).filter(Boolean);
  return recipientsOf(report).filter((to) => {
    const email = to.trim().toLowerCase();
    return !TEST_ADDRESS.test(email) && !stopped.includes(email);
  });
}

/** Emails the report (with Excel/PDF attached) to its recipients. */
export async function emailReport(report: ReportRow, result: QueryResult, opts: { notes?: string[]; alertLines?: string[] } = {}) {
  const to = recipientsOf(report);
  if (!to.length) throw new Error("This report has no email address to send to.");
  const alertHtml = opts.alertLines?.length
    ? `<div style="background:#fef2f2;border:1px solid #fecaca;border-radius:8px;padding:10px 14px;margin:12px 0"><b>⚠️ Alert</b><ul>${opts.alertLines.map((l) => `<li>${escapeHtml(l)}</li>`).join("")}</ul></div>`
    : "";
  const notes = opts.notes?.length ? `<p style="color:#b45309;font-size:12px">${opts.notes.map(escapeHtml).join("<br>")}</p>` : "";
  const html = `<div style="font-family:Arial,sans-serif;color:#18181b">
    <h2 style="margin:0 0 4px">${escapeHtml(report.title)}</h2>
    <p style="color:#52525b;margin:0 0 12px">${escapeHtml(report.explanation)}</p>
    ${alertHtml}${previewTable(result)}${notes}
    ${report.notes?.trim() ? `<div style="margin-top:14px;padding:10px 12px;background:#f4f4f5;border-radius:8px;font-size:12px;color:#3f3f46"><b>About this report</b><br>${escapeHtml(report.notes.trim()).replace(/\n/g, "<br>")}</div>` : ""}
    <p style="margin-top:16px"><a href="${siteUrl()}/dashboard">Open your dashboard</a></p>
    <p style="color:#a1a1aa;font-size:11px">Sent by AskSheet · ${escapeHtml(report.question)}</p></div>`;
  const subject = `${opts.alertLines?.length ? "⚠️ " : ""}${report.title} · ${new Date().toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric" })}`;
  await sendEmail(to, subject, html, await reportFiles(report, result, opts.notes?.join(" ")));
  const sql = await db();
  await sql`update reports set last_sent_at = now() where id = ${report.id}`;
}

/** Sends only the alert (no attachments) when a report isn't due but an alert fired. */
export async function emailAlert(report: ReportRow, result: QueryResult, alertLines: string[]) {
  const to = recipientsOf(report);
  if (!to.length) return;
  const html = `<div style="font-family:Arial,sans-serif;color:#18181b">
    <h2 style="margin:0 0 8px">⚠️ Alert: ${escapeHtml(report.title)}</h2>
    <ul>${alertLines.map((l) => `<li>${escapeHtml(l)}</li>`).join("")}</ul>
    ${previewTable(result, 10)}
    <p style="margin-top:16px"><a href="${siteUrl()}/dashboard">Open your dashboard</a></p></div>`;
  await sendEmail(to, `⚠️ Alert: ${report.title}`, html);
}

/** Checks a report's alerts against a fresh result and records the values for next time. */
export async function checkAlerts(report: ReportRow, result: QueryResult): Promise<string[]> {
  const sql = await db();
  const fired: string[] = [];
  for (const a of await alertsFor(report.id)) {
    const c = checkAlert(a, result);
    if (c.triggered) fired.push(`${describeAlert(a)[0].toUpperCase()}${describeAlert(a).slice(1)}: ${c.message}`);
    await sql`
      update alerts set last_value = ${c.value}, last_checked_at = now(),
        last_triggered_at = ${c.triggered ? sql`now()` : sql`last_triggered_at`}
      where id = ${a.id}`;
  }
  return fired;
}

/** Is the report due today? Uses India time, since the daily run is in the Indian morning. */
export function isDue(report: Pick<Report, "schedule" | "schedule_day">, now = new Date()): boolean {
  const ist = new Date(now.getTime() + 5.5 * 3600 * 1000);
  if (report.schedule === "daily") return true;
  if (report.schedule === "weekly") return ist.getUTCDay() === report.schedule_day;
  if (report.schedule === "monthly") return ist.getUTCDate() === report.schedule_day;
  return false;
}
