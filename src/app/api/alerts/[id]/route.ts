import { NextResponse, type NextRequest } from "next/server";
import { withUser } from "@/lib/server/api";
import { db } from "@/lib/server/db";

export const DELETE = withUser(async (user, _request: NextRequest, ctx: RouteContext<"/api/alerts/[id]">) => {
  const { id } = await ctx.params;
  const sql = await db();
  await sql`delete from alerts where id = ${id} and user_id = ${user.id}`;
  return NextResponse.json({ ok: true });
});
