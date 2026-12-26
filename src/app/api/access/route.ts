import { NextResponse } from "next/server";
import { withUser } from "@/lib/server/api";
import { decide, isAdmin, isUuid, listAccounts } from "@/lib/server/access";

const forbidden = () => NextResponse.json({ error: "Only the admin can see this." }, { status: 403 });

/** Admin only: every account and whether it is approved. */
export const GET = withUser(async (user) => {
  if (!isAdmin(user.email)) return forbidden();
  return NextResponse.json({ accounts: await listAccounts() });
});

/** Admin only: approve or reject an account. */
export const POST = withUser(async (user, request: Request) => {
  if (!isAdmin(user.email)) return forbidden();
  const { userId, action } = (await request.json()) as { userId?: string; action?: string };
  if (!isUuid(userId) || (action !== "approve" && action !== "reject")) {
    return NextResponse.json({ error: "Bad request." }, { status: 400 });
  }
  const out = await decide(userId, action, new URL(request.url).origin);
  if (!out) return NextResponse.json({ error: "Account not found." }, { status: 404 });
  return NextResponse.json(out);
});
