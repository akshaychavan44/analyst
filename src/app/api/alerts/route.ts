import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { notFound, withUser } from "@/lib/server/api";
import { db } from "@/lib/server/db";
import { getReport, toAlert } from "@/lib/server/reports";

const schema = z.object({
  report_id: z.string().uuid(),
  column_name: z.string().min(1).max(200),
  measure: z.enum(["latest", "total"]),
  condition: z.enum(["drops_pct", "rises_pct", "below", "above"]),
  threshold: z.number().finite(),
});

export const POST = withUser(async (user, request: NextRequest) => {
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Please fill in every part of the alert." }, { status: 400 });
  const a = parsed.data;
  const report = await getReport(user.id, a.report_id);
  if (!report) return notFound();
  const sql = await db();
  const [row] = await sql`
    insert into alerts (user_id, report_id, column_name, measure, condition, threshold)
    values (${user.id}, ${a.report_id}, ${a.column_name}, ${a.measure}, ${a.condition}, ${a.threshold})
    returning *`;
  return NextResponse.json({ alert: toAlert(row) });
});
