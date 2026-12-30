import { NextResponse, type NextRequest } from "next/server";
import { db } from "@/lib/server/db";
import { checkAlerts, emailAlert, emailReport, isDue, morningRecipientsOf, runReport, toReport } from "@/lib/server/reports";

export const maxDuration = 300;

/**
 * Runs once a day (see vercel.json, about 8 AM India time). Sends every
 * report that is due today and checks every alert.
 */
export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Not allowed." }, { status: 401 });
  }
  const started = Date.now();
  const sql = await db();
  const rows = await sql`
    select r.* from reports r
    where r.schedule <> 'none' or exists (select 1 from alerts a where a.report_id = r.id)
    order by r.created_at`;

  const log: { id: string; title: string; status: string }[] = [];
  for (const row of rows) {
    const saved = toReport(row);
    const report = { ...saved, recipients: morningRecipientsOf(saved) };
    // Checked here because an empty list would fall back to the owner's address.
    if (!report.recipients.length) {
      log.push({ id: report.id, title: report.title, status: "skipped: morning email is off" });
      continue;
    }
    if (Date.now() - started > 270_000) {
      log.push({ id: report.id, title: report.title, status: "skipped: out of time" });
      continue;
    }
    try {
      const { result, notes } = await runReport(report);
      const fired = await checkAlerts(report, result);
      if (isDue(report)) {
        await emailReport(report, result, { notes, alertLines: fired });
        log.push({ id: report.id, title: report.title, status: `sent${fired.length ? " with alert" : ""}` });
      } else if (fired.length) {
        await emailAlert(report, result, fired);
        log.push({ id: report.id, title: report.title, status: "alert sent" });
      } else {
        log.push({ id: report.id, title: report.title, status: "checked" });
      }
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      console.error("cron report failed", report.id, message);
      log.push({ id: report.id, title: report.title, status: `failed: ${message}` });
    }
  }
  return NextResponse.json({ ran: log.length, log });
}
