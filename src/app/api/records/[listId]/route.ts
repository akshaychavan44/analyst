import { NextResponse, type NextRequest } from "next/server";
import { withUser } from "@/lib/server/api";
import { db } from "@/lib/server/db";
import { getList, toRow } from "@/lib/server/records";

const notFound = () => NextResponse.json({ error: "List not found." }, { status: 404 });

/**
 * Records of one list. ?q= searches every field (name, phone, city…).
 * ?all=1 returns every record (for Excel export and for asking the AI).
 */
export const GET = withUser(async (user, request: NextRequest, ctx: RouteContext<"/api/records/[listId]">) => {
  const { listId } = await ctx.params;
  const list = await getList(user.id, listId);
  if (!list) return notFound();
  const q = (request.nextUrl.searchParams.get("q") ?? "").trim().slice(0, 100);
  const all = request.nextUrl.searchParams.get("all") === "1";
  const limit = all ? 50000 : 500;
  const sql = await db();
  const like = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  const where = q ? sql`and r.data::text ilike ${like}` : sql``;
  const [rows, [{ total }]] = await Promise.all([
    sql`select r.* from records r where r.list_id = ${list.id} ${where} order by r.updated_at desc limit ${limit}`,
    sql`select count(*)::int as total from records r where r.list_id = ${list.id} ${where}`,
  ]);
  return NextResponse.json({ list, rows: rows.map(toRow), total });
});

export const DELETE = withUser(async (user, _request: NextRequest, ctx: RouteContext<"/api/records/[listId]">) => {
  const { listId } = await ctx.params;
  const list = await getList(user.id, listId);
  if (!list) return notFound();
  const sql = await db();
  await sql`delete from record_lists where id = ${list.id}`;
  return NextResponse.json({ ok: true });
});
