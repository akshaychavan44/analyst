import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { withUser } from "@/lib/server/api";
import { db } from "@/lib/server/db";
import { toTask } from "@/lib/server/issues";

const schema = z.object({ status: z.enum(["open", "fixed"]).optional(), note: z.string().max(2000).optional() });

/** Marks a tracked problem fixed / open again, or changes its note. */
export const PATCH = withUser(async (user, request: NextRequest, ctx: RouteContext<"/api/issues/[id]">) => {
  const { id } = await ctx.params;
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success || !/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  const { status, note } = parsed.data;
  const sql = await db();
  const [row] = await sql`
    update issue_tasks set
      status = coalesce(${status ?? null}, status),
      note = coalesce(${note ?? null}, note),
      fixed_at = case when ${status ?? null}::text = 'fixed' then now() when ${status ?? null}::text = 'open' then null else fixed_at end,
      fixed_how = case when ${status ?? null}::text = 'fixed' then 'marked' when ${status ?? null}::text = 'open' then null else fixed_how end
    where id = ${id} and user_id = ${user.id} returning *`;
  if (!row) return NextResponse.json({ error: "Not found." }, { status: 404 });
  return NextResponse.json({ task: toTask(row) });
});

export const DELETE = withUser(async (user, _request: NextRequest, ctx: RouteContext<"/api/issues/[id]">) => {
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ ok: true });
  const sql = await db();
  await sql`delete from issue_tasks where id = ${id} and user_id = ${user.id}`;
  return NextResponse.json({ ok: true });
});
