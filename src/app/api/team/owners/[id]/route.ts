import { NextResponse, type NextRequest } from "next/server";
import { withUser } from "@/lib/server/api";
import { db } from "@/lib/server/db";

export const DELETE = withUser(async (user, _request: NextRequest, ctx: RouteContext<"/api/team/owners/[id]">) => {
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ ok: true });
  const sql = await db();
  await sql`delete from team_owners where id = ${id} and user_id = ${user.id}`;
  return NextResponse.json({ ok: true });
});
