import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { checkReadOnly } from "@/lib/data/sql-guard";
import { withUser } from "@/lib/server/api";
import { db } from "@/lib/server/db";
import { emailConfigured } from "@/lib/server/email";
import { toAlert, toReport } from "@/lib/server/reports";

const cell = z.union([z.string(), z.number(), z.boolean(), z.null()]);
export const reportFields = {
  title: z.string().trim().min(1).max(200),
  schedule: z.enum(["none", "daily", "weekly", "monthly"]),
  schedule_day: z.number().int().min(0).max(28),
  format: z.enum(["excel", "pdf", "both"]),
  recipients: z.array(z.string().trim().email().max(200)).max(20),
  notes: z.string().max(5000).optional(),
};

const createSchema = z.object({
  ...reportFields,
  question: z.string().max(2000),
  explanation: z.string().max(2000),
  sql: z.string().min(1).max(20000),
  chart: z.object({ type: z.enum(["bar", "line", "pie", "none"]), x: z.string().nullable(), y: z.array(z.string()) }),
  tables: z.array(z.string().regex(/^[a-z_][a-z0-9_]{0,99}$/)).min(1).max(30),
  result: z.object({
    columns: z.array(z.object({ name: z.string(), type: z.string() })),
    rows: z.array(z.record(z.string(), cell)).max(2000),
  }),
});

/** Everything the dashboard needs: reports, their alerts and the saved tables. */
export const GET = withUser(async (user) => {
  const sql = await db();
  const [reports, alerts, datasets] = await Promise.all([
    sql`select * from reports where user_id = ${user.id} order by created_at desc`,
    sql`select * from alerts where user_id = ${user.id} order by created_at`,
    sql`select id, name, source, sheet_url, row_count, columns, updated_at from datasets where user_id = ${user.id} order by name`,
  ]);
  return NextResponse.json({
    reports: reports.map((r) => {
      const rest: Partial<ReturnType<typeof toReport>> = toReport(r);
      delete rest.user_id;
      delete rest.owner_email;
      return rest;
    }),
    alerts: alerts.map(toAlert),
    datasets: datasets.map((d) => ({ ...d, updated_at: (d.updated_at as Date).toISOString() })),
    email: user.email,
    emailReady: emailConfigured(),
  });
});

export const POST = withUser(async (user, request: NextRequest) => {
  const parsed = createSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Some report details are missing or wrong." }, { status: 400 });
  const r = parsed.data;
  const blocked = checkReadOnly(r.sql);
  if (blocked) return NextResponse.json({ error: blocked }, { status: 400 });
  const sql = await db();
  const [row] = await sql`
    insert into reports (user_id, owner_email, title, question, explanation, notes, sql, chart, tables,
      schedule, schedule_day, format, recipients, last_result, last_run_at)
    values (${user.id}, ${user.email}, ${r.title}, ${r.question}, ${r.explanation}, ${r.notes ?? ""}, ${r.sql}, ${sql.json(r.chart)},
      ${r.tables}, ${r.schedule}, ${r.schedule_day}, ${r.format}, ${r.recipients}, ${sql.json(r.result)}, now())
    returning id`;
  return NextResponse.json({ id: row.id });
});
