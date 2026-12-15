import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { withUser } from "@/lib/server/api";
import { db } from "@/lib/server/db";
import { getList, saveRecords } from "@/lib/server/records";

const schema = z.object({ data: z.record(z.string(), z.union([z.string().max(2000), z.number(), z.null()])) });

/** Edits one record (validated the same way as new ones). */
export const PATCH = withUser(async (user, request: NextRequest, ctx: RouteContext<"/api/records/[listId]/rows/[id]">) => {
  const { listId, id } = await ctx.params;
  const list = await getList(user.id, listId);
  if (!list || !/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: "Not found." }, { status: 404 });
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid record." }, { status: 400 });
  const sql = await db();
  const [exists] = await sql`select 1 from records where id = ${id} and list_id = ${list.id}`;
  if (!exists) return NextResponse.json({ error: "Not found." }, { status: 404 });
  const out = await saveRecords(user.id, list, [parsed.data.data], { mode: "update", id });
  if (out.rejected.length) return NextResponse.json({ error: out.rejected[0].errors.join("; ") }, { status: 400 });
  return NextResponse.json(out);
});

export const DELETE = withUser(async (user, _request: NextRequest, ctx: RouteContext<"/api/records/[listId]/rows/[id]">) => {
  const { listId, id } = await ctx.params;
  const list = await getList(user.id, listId);
  if (!list || !/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ ok: true });
  const sql = await db();
  await sql`delete from records where id = ${id} and list_id = ${list.id}`;
  return NextResponse.json({ ok: true });
});
