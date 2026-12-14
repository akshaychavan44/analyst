import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { notFound, withUser } from "@/lib/server/api";
import { db } from "@/lib/server/db";
import { getReport } from "@/lib/server/reports";
import { reportFields } from "../route";

const updateSchema = z.object(reportFields).partial();

export const PATCH = withUser(async (user, request: NextRequest, ctx: RouteContext<"/api/reports/[id]">) => {
  const { id } = await ctx.params;
  const report = await getReport(user.id, id);
  if (!report) return notFound();
  const parsed = updateSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Please check the report settings." }, { status: 400 });
  const next = { ...report, ...parsed.data };
  const sql = await db();
  await sql`
    update reports set title = ${next.title}, schedule = ${next.schedule}, schedule_day = ${next.schedule_day},
      format = ${next.format}, recipients = ${next.recipients}, notes = ${next.notes ?? ""}
    where id = ${id} and user_id = ${user.id}`;
  return NextResponse.json({ ok: true });
});

export const DELETE = withUser(async (user, _request: NextRequest, ctx: RouteContext<"/api/reports/[id]">) => {
  const { id } = await ctx.params;
  const sql = await db();
  await sql`delete from reports where id = ${id} and user_id = ${user.id}`;
  return NextResponse.json({ ok: true });
});
