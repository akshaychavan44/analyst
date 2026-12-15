import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { withUser } from "@/lib/server/api";
import { getList, saveRecords } from "@/lib/server/records";

const value = z.union([z.string().max(2000), z.number(), z.null()]);
const schema = z.object({
  rows: z.array(z.record(z.string(), value)).min(1).max(5000),
  /** "update": a row whose ID already exists updates that record (for re-importing a fresh export). */
  mode: z.enum(["add", "update"]).default("add"),
});

/** Adds one record, or imports many from a spreadsheet. Every row is validated; bad rows are reported, not saved. */
export const POST = withUser(async (user, request: NextRequest, ctx: RouteContext<"/api/records/[listId]/rows">) => {
  const { listId } = await ctx.params;
  const list = await getList(user.id, listId);
  if (!list) return NextResponse.json({ error: "List not found." }, { status: 404 });
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid records (at most 5,000 per import)." }, { status: 400 });
  const out = await saveRecords(user.id, list, parsed.data.rows, { mode: parsed.data.mode });
  return NextResponse.json(out);
});
