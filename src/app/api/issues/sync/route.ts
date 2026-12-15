import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { withUser } from "@/lib/server/api";
import { db } from "@/lib/server/db";
import { issueKey } from "@/lib/team/types";

const schema = z.object({ table: z.string().max(200), source: z.string().max(300).default(""), keys: z.array(z.string().max(300)).max(100) });

/**
 * Called after a table's data check runs again (e.g. the corrected file was uploaded; matched by
 * table name or by the same file name):
 * open problems for that table that are no longer found are marked fixed automatically.
 */
export const POST = withUser(async (user, request: NextRequest) => {
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  const { table, source, keys } = parsed.data;
  const sql = await db();
  const open = await sql`select id, kind, column_name from issue_tasks where user_id = ${user.id} and status = 'open'
    and (table_name = ${table} or (${source}::text <> '' and source = ${source}))`;
  const gone = open.filter((t) => !keys.includes(issueKey(t.kind, t.column_name))).map((t) => t.id as string);
  if (gone.length) {
    await sql`update issue_tasks set status = 'fixed', fixed_how = 'auto', fixed_at = now() where id = any(${gone})`;
  }
  return NextResponse.json({ fixed: gone.length, stillOpen: open.length - gone.length });
});
