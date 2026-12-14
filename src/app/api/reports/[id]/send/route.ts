import { NextResponse, type NextRequest } from "next/server";
import { notFound, withUser } from "@/lib/server/api";
import { emailReport, getReport, recipientsOf, runReport } from "@/lib/server/reports";

export const maxDuration = 60;

/** "Send now": refreshes the report and emails it straight away. */
export const POST = withUser(async (user, _request: NextRequest, ctx: RouteContext<"/api/reports/[id]/send">) => {
  const { id } = await ctx.params;
  const report = await getReport(user.id, id);
  if (!report) return notFound();
  const { result, notes } = await runReport(report);
  await emailReport(report, result, { notes });
  return NextResponse.json({ sentTo: recipientsOf(report) });
});
