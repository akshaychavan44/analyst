import { NextResponse, type NextRequest } from "next/server";
import { decide, isUuid, verifySignature } from "@/lib/server/access";
import { errorResponse } from "@/lib/server/api";

/** The Approve / Reject button on the confirm page (opened from the admin's email). The signed link is the permission. */
export async function POST(request: NextRequest) {
  try {
    const form = await request.formData();
    const userId = String(form.get("u") ?? "");
    const action = String(form.get("a") ?? "");
    const token = String(form.get("t") ?? "");
    if (!isUuid(userId) || (action !== "approve" && action !== "reject") || !verifySignature(`${userId}:${action}`, token)) {
      return NextResponse.redirect(new URL("/access?done=invalid", request.url), { status: 303 });
    }
    const out = await decide(userId, action, request.nextUrl.origin);
    const url = new URL("/access", request.url);
    url.searchParams.set("done", out ? out.status : "missing");
    if (out?.email) url.searchParams.set("e", out.email);
    return NextResponse.redirect(url, { status: 303 });
  } catch (e) {
    return errorResponse(e);
  }
}
