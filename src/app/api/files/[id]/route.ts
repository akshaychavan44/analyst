import { NextResponse, type NextRequest } from "next/server";
import { withUser } from "@/lib/server/api";
import { isUuid } from "@/lib/server/access";
import { db } from "@/lib/server/db";
import { FILE_MAX_BYTES } from "@/lib/server/files";
import { deleteFiles, storedBytes } from "@/lib/server/storage";

const missing = () => NextResponse.json({ error: "File not found." }, { status: 404 });

/** Step 2 of saving a file: checks that the upload arrived, then shows it on all devices. */
export const PUT = withUser(async (user, _request: NextRequest, ctx: RouteContext<"/api/files/[id]">) => {
  const { id } = await ctx.params;
  if (!isUuid(id)) return missing();
  const sql = await db();
  const [row] = await sql`select storage_path from user_files where id = ${id} and user_id = ${user.id}`;
  if (!row) return missing();
  const bytes = await storedBytes(row.storage_path);
  if (!bytes || bytes > FILE_MAX_BYTES) return NextResponse.json({ error: "The upload did not finish." }, { status: 409 });
  await sql`update user_files set ready = true, bytes = ${bytes} where id = ${id} and user_id = ${user.id}`;
  return NextResponse.json({ ok: true });
});

export const DELETE = withUser(async (user, _request: NextRequest, ctx: RouteContext<"/api/files/[id]">) => {
  const { id } = await ctx.params;
  if (!isUuid(id)) return missing();
  const sql = await db();
  const [row] = await sql`select storage_path from user_files where id = ${id} and user_id = ${user.id}`;
  if (row) {
    await deleteFiles([row.storage_path]);
    await sql`delete from user_files where id = ${id} and user_id = ${user.id}`;
  }
  return NextResponse.json({ ok: true });
});
