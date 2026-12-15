import { NextResponse, type NextRequest } from "next/server";
import { SHEET_MAX_BYTES, sheetExportUrl } from "@/lib/data/sheet-url";
import { currentUserId } from "@/lib/supabase/server";

/**
 * Passes a Google Sheet's CSV through to the browser as a stream. Streaming
 * avoids Vercel's 4.5 MB limit on normal responses, so large sheets work.
 */
export async function GET(request: NextRequest) {
  if (!(await currentUserId())) {
    return NextResponse.json({ error: "Please sign in first." }, { status: 401 });
  }
  const target = sheetExportUrl(request.nextUrl.searchParams.get("url") ?? "");
  if (!target) {
    return NextResponse.json(
      { error: "That doesn't look like a Google Sheets link. Copy the link from the browser's address bar." },
      { status: 400 },
    );
  }

  const res = await fetch(target, { redirect: "follow", cache: "no-store" });
  const type = res.headers.get("content-type") ?? "";
  if (!res.ok || !res.body || type.includes("text/html")) {
    return NextResponse.json(
      {
        error:
          'Could not open the sheet. In Google Sheets click Share, set "General access" to "Anyone with the link" (Viewer), then try again.',
      },
      { status: 400 },
    );
  }

  let total = 0;
  const limiter = new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      total += chunk.byteLength;
      if (total > SHEET_MAX_BYTES) {
        controller.error(new Error("too large"));
        return;
      }
      controller.enqueue(chunk);
    },
  });

  return new Response(res.body.pipeThrough(limiter), {
    headers: { "content-type": "text/csv; charset=utf-8", "cache-control": "no-store" },
  });
}
