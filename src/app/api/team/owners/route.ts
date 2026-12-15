import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { withUser } from "@/lib/server/api";
import { db } from "@/lib/server/db";
import { toOwner } from "@/lib/server/issues";

const schema = z.object({
  name: z.string().trim().min(1).max(100),
  email: z.string().trim().email().max(200),
  team: z.string().trim().max(100).default(""),
  table_match: z.string().trim().max(100).default(""),
  column_match: z.string().trim().max(100).default(""),
});

export const GET = withUser(async (user) => {
  const sql = await db();
  const rows = await sql`select * from team_owners where user_id = ${user.id} order by team, name`;
  return NextResponse.json({ owners: rows.map(toOwner) });
});

/** Adds a person who looks after some data (by table and/or column). */
export const POST = withUser(async (user, request: NextRequest) => {
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Please give a name and a valid email." }, { status: 400 });
  const o = parsed.data;
  const sql = await db();
  const [row] = await sql`
    insert into team_owners (user_id, name, email, team, table_match, column_match)
    values (${user.id}, ${o.name}, ${o.email.toLowerCase()}, ${o.team}, ${o.table_match}, ${o.column_match})
    returning *`;
  return NextResponse.json({ owner: toOwner(row) });
});
