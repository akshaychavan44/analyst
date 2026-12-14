import { type NextRequest } from "next/server";
import { notFound, withUser } from "@/lib/server/api";
import { getReport, reportFiles, runReport } from "@/lib/server/reports";

export const maxDuration = 60;

/** Downloads the report as Excel or PDF, using fresh data. */
export const GET = withUser(async (user, request: NextRequest, ctx: RouteContext<"/api/reports/[id]/download">) => {
  const { id } = await ctx.params;
  const report = await getReport(user.id, id);
  if (!report) return notFound();
  const format = request.nextUrl.searchParams.get("format") === "pdf" ? "pdf" : "excel";
  const { result, notes } = await runReport(report);
  const [file] = await reportFiles({ ...report, format }, result, notes.join(" "));
  return new Response(new Uint8Array(file.content), {
    headers: {
      "content-type": file.contentType,
      "content-disposition": `attachment; filename="${file.filename}"`,
      "cache-control": "no-store",
    },
  });
});
