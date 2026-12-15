import { NextResponse, type NextRequest } from "next/server";
import { withUser } from "@/lib/server/api";
import { db } from "@/lib/server/db";
import { remindTasks, toTask } from "@/lib/server/issues";

/** Sends a reminder for every open problem this person has on the same table. */
export const POST = withUser(async (user, _request: NextRequest, ctx: RouteContext<"/api/issues/[id]/remind">) => {
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: "Not found." }, { status: 404 });
  const sql = await db();
  const [task] = await sql`select * from issue_tasks where id = ${id} and user_id = ${user.id}`;
  if (!task) return NextResponse.json({ error: "Not found." }, { status: 404 });
  const rows = await sql`select * from issue_tasks where user_id = ${user.id} and status = 'open'
    and table_name = ${task.table_name} and owner_email = ${task.owner_email} order by created_at`;
  if (!rows.length) return NextResponse.json({ error: "Nothing open to remind about." }, { status: 400 });
  await remindTasks(user.email, rows.map(toTask));
  return NextResponse.json({ reminded: rows.length });
});
