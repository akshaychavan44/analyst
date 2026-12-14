import { NextResponse, type NextRequest } from "next/server";
import { notFound, withUser } from "@/lib/server/api";
import { getReport, runReport } from "@/lib/server/reports";

export const maxDuration = 60;

/** Re-runs a saved report on the latest data (live Google Sheets are re-read). */
export const POST = withUser(async (user, _request: NextRequest, ctx: RouteContext<"/api/reports/[id]/run">) => {
  const { id } = await ctx.params;
  const report = await getReport(user.id, id);
  if (!report) return notFound();
  const { result, notes } = await runReport(report);
  return NextResponse.json({ result: { ...result, rows: result.rows.slice(0, 2000) }, notes, ranAt: new Date().toISOString() });
});
