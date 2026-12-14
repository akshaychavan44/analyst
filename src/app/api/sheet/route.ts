import { NextResponse, type NextRequest } from "next/server";
import { SHEET_MAX_BYTES as MAX_BYTES, sheetExportUrl as exportUrl } from "@/lib/data/sheet-url";
import { currentUserId } from "@/lib/supabase/server";

export async function GET(request: NextRequest) {
  if (!(await currentUserId())) {
    return NextResponse.json({ error: "Please sign in first." }, { status: 401 });
  }
  const target = exportUrl(request.nextUrl.searchParams.get("url") ?? "");
  if (!target) {
    return NextResponse.json(
      { error: "That doesn't look like a Google Sheets link. Copy the link from the browser's address bar." },
      { status: 400 },
    );
  }

  const res = await fetch(target, { redirect: "follow", cache: "no-store" });
  const type = res.headers.get("content-type") ?? "";
  if (!res.ok || type.includes("text/html")) {
    return NextResponse.json(
      {
        error:
          'Could not open the sheet. In Google Sheets click Share, set "General access" to "Anyone with the link" (Viewer), then try again.',
      },
      { status: 400 },
    );
  }
  const csv = await res.text();
  if (csv.length > MAX_BYTES) {
    return NextResponse.json(
      { error: "This sheet is too large to link (over 4 MB). Download it as .xlsx or .csv and upload the file instead." },
      { status: 413 },
    );
  }
  return NextResponse.json({ csv, title: "google_sheet" });
}
